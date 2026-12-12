import {
  channel,
  lineupOf,
  rules,
  SERVER,
  USER,
} from "@stationbreak/core/src/testing/lineupCodecFixtures";
import {
  decodeLineup,
  encodeLineup,
} from "@stationbreak/core/src/engine/lineup/lineupCodec";
import {
  starterSource,
  type LineupChannel,
} from "@stationbreak/core/src/engine/lineup/lineup";
import { refreshMeta } from "@stationbreak/core/src/engine/lineup/refreshMeta";
import { LineupLimits } from "@stationbreak/core/src/model/lineupLimits";
import { decodeUtf8Strict } from "@stationbreak/core/src/primitives/utf8";
import { NO_EXTRAS, type Source } from "@stationbreak/core/src/rules/types";
import { CollectionNames } from "@stationbreak/core/src/model/types";
import { SyntheticLibrary } from "@stationbreak/core/src/testing/syntheticLibrary";
import { snapshotOf } from "../runEngine";
import { planAndBuild } from "../data/plan";
import { slottedFileKeyValueStore } from "../kids/slottedFileStore";
import type { FilePort } from "../platform/filePort";
import { LineupFileStore } from "./lineupFileStore";
import { LineupKeeper } from "./lineupKeeper";

// The biggest file there can be (just under the 1 MiB cap, long non-ASCII names so the UTF-8 paths are not the cheap ASCII ones),
// through everything a start and a save do on the JS thread, timed. The bound is a tripwire for a change that makes it much worse
// on the machine running the tests, not a budget for the device (a Hermes stick is several times slower: see the PR).

const server: string = SERVER;
const user: string = USER;

class MemoryFiles implements FilePort {
  readonly files = new Map<string, string>();
  async exists(path: string) {
    return this.files.has(path);
  }
  async read(path: string) {
    return this.files.get(path) ?? "";
  }
  async write(path: string, text: string) {
    this.files.set(path, text);
  }
  async remove(path: string) {
    this.files.delete(path);
  }
}

function worstLineup() {
  const tags = (n: number): Source[] =>
    Array.from({ length: 200 }, (_, i) => ({
      kind: "tag",
      name: `t${n}-${i}-` + "é".repeat(90),
      extras: NO_EXTRAS,
    }));
  const one = (n: number): LineupChannel =>
    channel(
      `starter:w${n}`,
      n,
      "on",
      starterSource({
        recipeKey: `w${n}`,
        edited: false,
        rules: rules(`W${n}`, tags(n)),
      }),
    );
  // The channels are all the same size, so one measures them all: as many as fit under 97% of the cap.
  const perChannel = encodeLineup(lineupOf([one(1)]), refreshMeta()).length;
  const count = Math.floor((LineupLimits.MAX_FILE_BYTES * 0.97) / perChannel);
  const channels = Array.from({ length: count }, (_, i) => one(i + 1));
  return lineupOf(channels);
}

const ms = <T>(
  label: string,
  times: Record<string, number>,
  run: () => T,
): T => {
  const t0 = performance.now();
  const out = run();
  times[label] = Math.round((performance.now() - t0) * 10) / 10;
  return out;
};

describe("a planned lineup's file", () => {
  it("the synthetic library's planned lineup reads back in a fraction of the worst case, timed", () => {
    const { snapshot, names } = snapshotOf(new SyntheticLibrary(1500));
    const planned = planAndBuild(snapshot, names, {
      server: SERVER,
      user: USER,
      nowMs: 1_794_427_200_000n,
      offsetMinutes: 0,
      collectionNames: new CollectionNames(new Map()),
      clock: () => 0,
    });
    const times: Record<string, number> = {};
    const bytes = ms("encode", times, () =>
      encodeLineup(planned.lineup, planned.meta),
    );
    ms("decode", times, () => decodeLineup(bytes));
    console.log(
      `planned lineup file ${bytes.length} bytes, ${planned.lineup.channels.length} channels, ms: ${JSON.stringify(times)}`,
    );
    expect(bytes.length).toBeLessThan(LineupLimits.MAX_FILE_BYTES);
  });
});

describe("the worst-case lineup file", () => {
  it("encodes, reads back and goes through the store inside a generous bound, and is timed", async () => {
    const lineup = worstLineup();
    const times: Record<string, number> = {};
    const bytes = ms("encode", times, () =>
      encodeLineup(lineup, refreshMeta()),
    );
    expect(bytes.length).toBeGreaterThan(LineupLimits.MAX_FILE_BYTES * 0.9);
    expect(bytes.length).toBeLessThanOrEqual(LineupLimits.MAX_FILE_BYTES);
    const text = ms("bytesToText", times, () => decodeUtf8Strict(bytes));
    expect(text).not.toBeNull();
    const again = ms("textToBytes", times, () =>
      new TextEncoder().encode(text!),
    );
    expect(
      again.length === bytes.length && again.every((b, i) => b === bytes[i]),
    ).toBe(true);
    const back = ms("decode", times, () => decodeLineup(bytes));
    expect(back.kind).toBe("loaded");

    const files = new MemoryFiles();
    const keeper = new LineupKeeper(
      new LineupFileStore(slottedFileKeyValueStore(files)),
    );
    await keeper.start(server, user);
    const t0 = performance.now();
    expect(await keeper.save(server, user, lineup, refreshMeta())).toBe(true);
    times["save (encode, check decode, write)"] =
      Math.round((performance.now() - t0) * 10) / 10;
    const t1 = performance.now();
    const start = await new LineupKeeper(
      new LineupFileStore(slottedFileKeyValueStore(files)),
    ).start(server, user);
    times["start (read, encode text, decode)"] =
      Math.round((performance.now() - t1) * 10) / 10;
    expect(start.reason).toBe("loaded");
    console.log(
      `worst-case file ${bytes.length} bytes, ${lineup.channels.length} channels, ms: ${JSON.stringify(times)}`,
    );
    for (const value of Object.values(times)) expect(value).toBeLessThan(5000);
  });
});
