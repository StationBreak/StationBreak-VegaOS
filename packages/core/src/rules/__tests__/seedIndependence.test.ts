// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { canonicalId, type CanonicalId } from "../../model/types";
import { GAMMA } from "../../primitives/seeds";
import { splitmix64 } from "../../primitives/splitmix64";
import { ExampleFiles } from "../../testing/exampleFiles";
import {
  copyRules,
  minimalRules,
  readOk,
  rulesOf,
  textOf,
  withField,
} from "../../testing/rulesSupport";
import { Src, orderingOf } from "../../testing/snapshots";
import { readRulesText } from "../reader";
import type { JsonObject, JsonValue } from "../strictJson";
import {
  effectiveExclusions,
  effectiveGridMinutes,
  type ChannelRules,
  type Source,
  type Timing,
} from "../types";
import { RULES_LIMITS, RulesTypeError, codePoints } from "../vocabulary";
import { writeRules } from "../writer";

// Ported from SeedIndependenceTest.kt. Property test (a hand-written loop, no framework): editing any field except the
// seed, then writing and reading the file again, never changes the seed or the text of the seed. The cases come from a
// fixed SplitMix64 stream, so a failure repeats exactly.

// Vigna's SplitMix64 generator: draw k is splitmix64(state + (k - 1) * gamma), using the real primitive.
class Stream {
  private state: bigint;

  constructor(state: bigint) {
    this.state = state;
  }

  next(): bigint {
    const out = splitmix64(this.state);
    this.state = BigInt.asUintN(64, this.state + GAMMA);
    return out;
  }

  below(bound: number): number {
    return Number(this.next() % BigInt(bound));
  }

  pick<T>(items: readonly T[]): T {
    return items[this.below(items.length)];
  }

  id(): CanonicalId {
    let text = "";
    for (let index = 0; index < 32; index++) {
      text += "0123456789abcdef"[this.below(16)];
    }
    return canonicalId(text);
  }
}

const namePieces = [
  "a",
  "Z",
  " ",
  "é",
  "Ж",
  "\u{1F600}",
  "\u{1F3AC}",
  "7",
  "-",
  '"',
  "\\",
];
const ratings = [
  "TV-Y",
  "TV-G",
  "Approved",
  "TV-Y7-FV",
  "PG",
  "PG-13",
  "TV-14",
  "R",
  "NC-17",
  "TV-AO",
];
const epochHours = [1, 2, 3, 4, 6, 8, 12, 24];

function randomName(s: Stream): string {
  let raw = "";
  const length = 1 + s.below(100);
  for (let index = 0; index < length; index++) raw += s.pick(namePieces);
  return clip(raw);
}

// Keeps a generated name inside 100 code points without splitting a pair.
function clip(text: string): string {
  let out = text;
  while (codePoints(out) > RULES_LIMITS.MAX_NAME_CODE_POINTS) {
    out = out.slice(0, -1);
  }
  const last = out.charCodeAt(out.length - 1);
  if (out.length > 0 && last >= 0xd800 && last <= 0xdbff) {
    const dropped = out.slice(0, -1);
    return dropped.length === 0 ? "a" : dropped;
  }
  return out;
}

function randomSource(s: Stream): Source {
  switch (s.below(6)) {
    case 0:
      return Src.library(s.id());
    case 1:
      return Src.genre(s.pick(["Comedy", "Dráma", "Animé", "Sci-Fi"]));
    case 2:
      return Src.collection(s.id());
    case 3:
      return Src.tag(s.pick(["Late Night", "\u{1F600}", "x"]));
    case 4:
      return Src.yearRange(1900 + s.below(50), 1950 + s.below(70));
    default:
      return Src.series(s.id());
  }
}

function randomExtra(s: Stream): [string, JsonValue] {
  const key = s.pick([
    "seedHint",
    "note",
    "future",
    "formatVersionHint",
    "sources2",
  ]);
  let value: JsonValue;
  switch (s.below(3)) {
    case 0:
      value = "18446744073709551615";
      break;
    case 1:
      value = { kind: "number", text: String(s.below(1000)) };
      break;
    default:
      value = new Map<string, JsonValue>([["n", true]]);
  }
  return [key, value];
}

function withTiming(
  r: ChannelRules,
  change: (t: Timing) => Timing,
): ChannelRules {
  return copyRules(r, { timing: change(r.timing) });
}

function withDay(
  r: ChannelRules,
  change: (day: Timing["broadcastDay"]) => Timing["broadcastDay"],
): ChannelRules {
  return withTiming(r, (it) => ({
    ...it,
    broadcastDay: change(it.broadcastDay),
  }));
}

/** A start time; on the hour when the grid is hourly, because a half-hour start is invalid there. */
function randomStart(s: Stream, gridMinutes: number): string {
  const hour = String(s.below(24)).padStart(2, "0");
  const minutes = gridMinutes === 60 ? ["00"] : ["00", "30"];
  return `${hour}:${s.pick(minutes)}`;
}

// The rules here are version 1, so only the version 1 modes.
const version1Modes = ["shuffle", "chronological", "randomInOrder"] as const;

/** Each entry changes one field other than the seed. */
const edits: ((r: ChannelRules, s: Stream) => ChannelRules)[] = [
  (r, s) => copyRules(r, { name: randomName(s) }),
  (r) => copyRules(r, { name: null }),
  (r, s) =>
    copyRules(r, { maxRating: s.below(4) === 0 ? null : s.pick(ratings) }),
  (r, s) =>
    copyRules(r, {
      ordering: s.below(4) === 0 ? null : orderingOf(s.pick(version1Modes)),
    }),
  (r, s) => withTiming(r, (it) => ({ ...it, blockLength: 1 + s.below(100) })),
  (r, s) => withTiming(r, (it) => ({ ...it, alignToGrid: s.below(2) === 0 })),
  (r, s) => withTiming(r, (it) => ({ ...it, epochHours: s.pick(epochHours) })),
  (r, s) =>
    withDay(r, (it) => ({ ...it, utcOffsetMinutes: (s.below(105) - 48) * 15 })),
  (r, s) =>
    withTiming(r, (t) => ({
      ...t,
      broadcastDay: {
        ...t.broadcastDay,
        start: randomStart(s, effectiveGridMinutes(t)),
      },
    })),
  (r, s) => withTiming(r, (it) => ({ ...it, graceHours: s.below(49) })),
  (r, s) =>
    withTiming(r, (it) => ({ ...it, minRuntimeSeconds: 1 + s.below(3600) })),
  (r, s) => withTiming(r, (t) => ({ ...t, gridMinutes: s.pick([15, 30]) })),
  (r, s) => copyRules(r, { sources: [...r.sources, randomSource(s)] }),
  (r, s) =>
    copyRules(r, { exclusions: [...effectiveExclusions(r), randomSource(s)] }),
  (r) => copyRules(r, { sources: [...r.sources].reverse() }),
  (r, s) => {
    const extras: JsonObject = new Map(r.extras);
    const [key, value] = randomExtra(s);
    extras.set(key, value);
    return copyRules(r, { extras });
  },
];

function seedText(written: string): string {
  const root = JSON.parse(written) as Record<string, unknown>;
  return root.seed as string;
}

function rulesFor(name: string, text: string): ChannelRules {
  const rules = rulesOf(readRulesText(text));
  if (rules === null) throw new Error(`${name}: not readable`);
  return rules;
}

describe("SeedIndependence", () => {
  it("editingAnyOtherFieldNeverChangesTheSeed", () => {
    const bases = [...ExampleFiles.valid].map(
      ([name, text]) => [name, rulesFor(name, text)] as const,
    );

    const stream = new Stream(0x5eed5eedn);
    for (let testCase = 0; testCase < 1000; testCase++) {
      const [name, base] = bases[testCase % bases.length];
      let rules = base;
      const times = 1 + stream.below(3);
      for (let step = 0; step < times; step++) {
        rules = stream.pick(edits)(rules, stream);
      }
      const written = writeRules(rules);
      const context = `case ${testCase} from ${name}`;
      expect([context, seedText(written)]).toEqual([
        context,
        base.seed.toString(),
      ]);
      const reread = rulesOf(readRulesText(written));
      expect([`${context}: ${written}`, reread === null]).toEqual([
        `${context}: ${written}`,
        false,
      ]);
      const again = reread as ChannelRules;
      expect([context, again.seed]).toEqual([context, base.seed]);
      expect([context, again]).toEqual([context, rules]);
      expect([context, writeRules(again)]).toEqual([context, written]);
    }
  });

  it("anExtraFieldNamedSeedCannotBeBuilt", () => {
    const base = readOk(
      textOf(withField(minimalRules(), "seed", "18446744073709551614")),
    );
    expect(() => copyRules(base, { extras: new Map([["seed", "1"]]) })).toThrow(
      RulesTypeError,
    );
    expect(seedText(writeRules(base))).toBe("18446744073709551614");
  });
});
