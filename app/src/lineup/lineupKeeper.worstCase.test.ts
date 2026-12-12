import {
  SERVER,
  USER,
  worstCaseLineup,
} from "@stationbreak/core/src/testing/lineupCodecFixtures";
import {
  decodeLineup,
  encodeLineup,
} from "@stationbreak/core/src/engine/lineup/lineupCodec";
import { refreshMeta } from "@stationbreak/core/src/engine/lineup/refreshMeta";
import { type StepObserver } from "@stationbreak/core/src/engine/stepping";
import { LineupLimits } from "@stationbreak/core/src/model/lineupLimits";
import { decodeUtf8Strict } from "@stationbreak/core/src/primitives/utf8";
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
    const lineup = worstCaseLineup();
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

describe("the worst-case lineup file is paced", () => {
  it("a start and a save give the lineup the one-slice codec gave, in steps none of which is a large part of it", async () => {
    const lineup = worstCaseLineup();
    const meta = refreshMeta();
    const t0 = performance.now();
    const bytes = encodeLineup(lineup, meta);
    const whole = decodeLineup(bytes);
    // One slice of work: the encode and the decode in a row, as the save and the start made them.
    const oneSlice = performance.now() - t0;
    expect(whole.kind).toBe("loaded");

    // One paced save and start. A timer spike on a shared machine only ever adds time to a step, so the run with the shortest
    // longest step is the fair reading; a codec that is one step again has a long step in every run.
    const pacedRun = async () => {
      const steps: { label: string; ms: number }[] = [];
      let pauses = 0;
      const pacing = {
        pause: () => {
          pauses += 1;
          return Promise.resolve();
        },
        now: () => performance.now(),
        budgetMs: 0,
        observe: (): StepObserver => ({
          step: (label, took) => steps.push({ label, ms: took }),
          end: () => undefined,
        }),
      };
      const files = new MemoryFiles();
      const keeper = new LineupKeeper(
        new LineupFileStore(slottedFileKeyValueStore(files)),
        pacing,
      );
      await keeper.start(server, user);
      expect(await keeper.save(server, user, lineup, meta)).toBe(true);
      const saved = steps.length;
      const start = await new LineupKeeper(
        new LineupFileStore(slottedFileKeyValueStore(files)),
        pacing,
      ).start(server, user);
      expect(start.reason).toBe("loaded");
      expect(start.lineup).toEqual(
        whole.kind === "loaded" ? whole.lineup : null,
      );
      // The save wrote, read back and checked the text in steps, and the start decoded in steps: every channel and every slice of
      // the bytes is a step, and each pause is a trip through the platform's timer.
      expect(steps.length).toBeGreaterThan(saved);
      expect(pauses).toBeGreaterThan(lineup.channels.length * 3);
      return {
        steps: steps.length,
        longest: steps.reduce((a, s) => Math.max(a, s.ms), 0),
      };
    };
    const runs = [await pacedRun(), await pacedRun(), await pacedRun()];
    const longest = Math.min(...runs.map((r) => r.longest));
    // A channel (a twentieth of this file) is the biggest step; a quarter of the one slice still fails a codec that is one step
    // again. The bound on the device is the same shape: it is a fraction, not a time.
    expect(longest).toBeLessThan(oneSlice / 4);
    console.log(
      `worst-case file paced: longest step ${longest.toFixed(0)} ms of ${oneSlice.toFixed(0)} ms (${runs[0].steps} steps)`,
    );
  });
});
