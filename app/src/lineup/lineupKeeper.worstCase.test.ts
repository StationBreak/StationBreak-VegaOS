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
import {
  decodeUtf8Strict,
  UTF8_STEP_BYTES,
} from "@stationbreak/core/src/primitives/utf8";
import { CollectionNames } from "@stationbreak/core/src/model/types";
import { SyntheticLibrary } from "@stationbreak/core/src/synthetic/syntheticLibrary";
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
    const bytes = encodeLineup(lineup, meta);
    const whole = decodeLineup(bytes);
    expect(whole.kind).toBe("loaded");

    // The steps are bounded by the DATA they read, not by a clock: the codec yields every UTF8_STEP_BYTES bytes of the file and after
    // each channel (a count of bytes and of channels, so where the yields fall is the same on every run: engine/stepping.ts,
    // utf8.ts). So the check counts steps and does not time them: a wall-clock bound on the longest step flaked on a busy machine,
    // where one preempted step of a few milliseconds is more than a quarter of a fast cold reading of the whole.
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
    expect(start.lineup).toEqual(whole.kind === "loaded" ? whole.lineup : null);
    // The save wrote, read back and checked the text in steps, and the start decoded in steps: every channel and every slice of
    // the bytes is a step, and each pause is a trip through the platform's timer.
    expect(steps.length).toBeGreaterThan(saved);
    expect(pauses).toBeGreaterThan(lineup.channels.length * 3);

    const count = (label: string) =>
      steps.filter((s) => s.label === label).length;
    const channels = lineup.channels.length;
    // The biggest step is a slice of the bytes or one channel, whichever is larger. The floors are written out here, not taken from
    // the codec's own constants, so a codec that is one step again, or whose slice grows back toward the whole file, fails them: the
    // fixture has at least 8 channels, each step of the channel kind is one of them, and the file is read in at least 16 slices (the
    // save's check and the start each decode the whole of it).
    expect(channels).toBeGreaterThanOrEqual(8);
    expect(count("lineup-encode")).toBe(channels);
    expect(count("lineup-channels")).toBeGreaterThanOrEqual(channels * 2);
    expect(count("utf8")).toBeGreaterThanOrEqual(2 * 16);
    const biggestStepBytes = Math.max(
      UTF8_STEP_BYTES,
      Math.ceil(bytes.length / channels),
    );
    // Evidence for a person reading the log, not a bound: the clock is not asserted on.
    const longest = steps.reduce((a, s) => Math.max(a, s.ms), 0);
    console.log(
      `worst-case file paced: ${steps.length} steps, longest ${longest.toFixed(0)} ms, biggest step about ${biggestStepBytes} of ${bytes.length} bytes`,
    );
  });
});
