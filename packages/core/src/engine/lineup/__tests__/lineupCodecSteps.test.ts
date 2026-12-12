// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { crc32 } from "../../../primitives/crc32";
import { UTF8_STEP_BYTES } from "../../../primitives/utf8";
import * as rulesReader from "../../../rules/reader";
import { worstCaseLineup } from "../../../testing/lineupCodecFixtures";
import { stableHash } from "../../../testing/stableHash";
import { runAsync, runSync, type StepObserver } from "../../stepping";
import {
  decodeLineup,
  decodeLineupSteps,
  encodeLineup,
  encodeLineupSteps,
} from "../lineupCodec";
import { refreshMeta } from "../refreshMeta";

// A stored lineup of up to a megabyte is read and written on the JS thread, and on a Fire TV stick that was 2.3 s in one slice
// (#462), over the platform's five-second limit once a second such slice followed. The codec is written once as steps; these pin
// that the steps give what the codec gave before it was made steppable (FROZEN: made by main at 4a126f2, the one-slice codec,
// from the worst-case file) and that no step is more than a slice of the bytes or one channel.

// The worst-case file (`worstCaseLineup()`: 20 channels of about 50 KB each, 1,008,268 bytes) as the one-slice codec wrote and
// read it. Hashes of the values, not of the code that made them.
const FROZEN = {
  bytes: 1_008_268,
  crc: 3_780_416_436,
  decoded: "a27ffa04b4421b7f:583027",
} as const;

const lineup = worstCaseLineup();
const file = encodeLineup(lineup, refreshMeta());

/** Runs `steps` to the end, telling `between(label)` at every step. */
function drive<T>(
  steps: Generator<unknown, T>,
  between: (label: string) => void,
): T {
  for (;;) {
    const next = steps.next();
    if (next.done === true) return next.value;
    between(String(next.value));
  }
}

describe("the worst-case lineup file, as steps", () => {
  it("is the file the one-slice codec wrote, and reads back as the one-slice codec read it", () => {
    expect(file.length).toBe(FROZEN.bytes);
    expect(crc32(file)).toBe(FROZEN.crc);
    expect(stableHash(decodeLineup(file))).toBe(FROZEN.decoded);
    expect(stableHash(runSync(decodeLineupSteps(file)))).toBe(FROZEN.decoded);
  });

  it("writes the same bytes as steps, one step per channel", () => {
    const labels: string[] = [];
    const bytes = drive(encodeLineupSteps(lineup, refreshMeta()), (l) =>
      labels.push(l),
    );
    expect(bytes.length).toBe(FROZEN.bytes);
    expect(crc32(bytes)).toBe(FROZEN.crc);
    expect(labels).toEqual(lineup.channels.map(() => "lineup-encode"));
  });

  describe("reading it", () => {
    // Bytes read, and rules files read, since the last step: the two things a slice of the decode is made of.
    function counted() {
      let byteReads = 0;
      const bytes = new Proxy(file, {
        get(target, prop) {
          if (typeof prop === "string" && /^\d+$/.test(prop)) byteReads += 1;
          const got = Reflect.get(target, prop) as unknown;
          return typeof got === "function"
            ? (got as (...a: unknown[]) => unknown).bind(target)
            : got;
        },
      });
      const spy = jest.spyOn(rulesReader, "readRulesText");
      const perStep: { label: string; bytes: number; rules: number }[] = [];
      let markBytes = 0;
      let markRules = 0;
      const note = (label: string) => {
        perStep.push({
          label,
          bytes: byteReads - markBytes,
          rules: spy.mock.calls.length - markRules,
        });
        markBytes = byteReads;
        markRules = spy.mock.calls.length;
      };
      return { bytes, perStep, note, spy };
    }

    afterEach(() => jest.restoreAllMocks());

    it("reads at most one slice of the bytes, or the rules of one channel, between two steps, and reads the frozen lineup", () => {
      const { bytes, perStep, note } = counted();
      const decoded = drive(decodeLineupSteps(bytes), note);
      note("end");
      expect(stableHash(decoded)).toBe(FROZEN.decoded);
      const utf8 = perStep.filter((s) => s.label === "utf8");
      expect(utf8.length).toBeGreaterThanOrEqual(
        Math.floor(file.length / (UTF8_STEP_BYTES + 3)),
      );
      for (const step of perStep) {
        // A slice and the continuation bytes of the sequence it ends in.
        expect(step.bytes).toBeLessThanOrEqual(UTF8_STEP_BYTES + 4);
        // A channel's rules, and the rules it holds for after the boundary.
        expect(step.rules).toBeLessThanOrEqual(2);
      }
      expect(perStep.reduce((n, s) => n + s.rules, 0)).toBeGreaterThanOrEqual(
        lineup.channels.length,
      );
      // One step for each channel's source and one for its upgrade, so none holds two channels.
      expect(perStep.filter((s) => s.label === "lineup-channels").length).toBe(
        lineup.channels.length,
      );
      expect(perStep.filter((s) => s.label === "lineup-upgrade").length).toBe(
        lineup.channels.length,
      );
    });

    it("paced at every step (a clock that moves) it gives the same lineup, and the longest step is a fraction of the one-slice decode", async () => {
      const t0 = performance.now();
      decodeLineup(file);
      const whole = performance.now() - t0;
      let longest = 0;
      const observe = (): StepObserver => ({
        step: (_label, ms) => {
          longest = Math.max(longest, ms);
        },
        end: () => undefined,
      });
      let pauses = 0;
      const decoded = await runAsync(decodeLineupSteps(file), {
        pause: () => {
          pauses += 1;
          return Promise.resolve();
        },
        now: () => performance.now(),
        budgetMs: 0,
        observe,
      });
      expect(stableHash(decoded)).toBe(FROZEN.decoded);
      expect(pauses).toBeGreaterThan(lineup.channels.length);
      // The channel is the biggest step (about a twentieth of the file here) and the rest are slices of it: a quarter of the
      // whole leaves room for a noisy machine and still fails a decode that is one step again.
      expect(longest).toBeLessThan(whole / 4);
    });

    it("a file that is not valid UTF-8, or not a lineup, is unreadable as steps too", () => {
      const cut = file.slice(0, file.length - 1);
      const bad = Uint8Array.from([...file.slice(0, 5000), 0xc0, 0x80]);
      for (const input of [cut, bad, new Uint8Array(0)]) {
        expect(runSync(decodeLineupSteps(input))).toEqual(decodeLineup(input));
        expect(runSync(decodeLineupSteps(input))).toEqual({
          kind: "unreadable",
        });
      }
    });
  });
});
