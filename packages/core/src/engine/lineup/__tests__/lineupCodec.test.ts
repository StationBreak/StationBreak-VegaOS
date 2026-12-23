// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  channel,
  genre,
  leftovers,
  lineupOf,
  rules,
  starter,
  tag,
  SERVER,
  USER,
} from "../../../testing/lineupCodecFixtures";
import {
  BASE_VERSION,
  decodeLineup,
  encodeLineup,
  VERSION,
  type DecodedLineup,
} from "../lineupCodec";
import {
  copyLineupChannel,
  createLineup,
  customSource,
  starterSource,
  type ChannelSourceStarter,
  type Lineup,
} from "../lineup";
import { refreshMeta } from "../refreshMeta";
import { RULES_LIMITS } from "../../../rules/vocabulary";
import { checkChannelRules } from "../../../rules/types";

// Ported from LineupCodecTest.kt (the 28 tests, same inputs and expected values) at the reference pin. `repairs` is not
// ported (see lineupCodec.ts), so the Decoded.Loaded values carry no record.

type Tree = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const omit = (o: Tree, key: string): Tree => {
  const copy = { ...o };
  delete copy[key];
  return copy;
};
const text = (b: Uint8Array) => new TextDecoder().decode(b);
const bytes = (t: string) => new TextEncoder().encode(t);
const decode = (t: string | Tree) =>
  decodeLineup(bytes(typeof t === "string" ? t : JSON.stringify(t)));
const loadedOf = (d: DecodedLineup) => {
  if (d.kind !== "loaded") throw new Error(`expected loaded, got ${d.kind}`);
  return d;
};
const unreadable: DecodedLineup = { kind: "unreadable" };

const full: Lineup = lineupOf(
  [
    starter(
      "toons",
      10,
      "on",
      rules("Toons", [genre("Animation")], { maxRating: "G" }),
    ),
    leftovers("kids-odds-and-ends", 99, "PG"),
    copyLineupChannel(
      starter("laughs", 110, "shelf", rules("Laughs", [genre("Comedy")])),
      { numberOverride: 111, nameOverride: "Our laughs" },
    ),
    leftovers("odds-and-ends", 199, null),
    channel(
      "starter:whodunit",
      210,
      "userHidden",
      starterSource({
        recipeKey: "whodunit",
        edited: true,
        rules: rules("Whodunit", [genre("Crime")], {
          exclusions: [tag("gore")],
        }),
      }),
      5n,
    ),
    channel("custom-1", 600, "on", customSource(rules("Mine", [tag("mine")]))),
    starter(
      "rockets",
      null,
      "shelf",
      rules("Rockets", [genre("Science Fiction")]),
    ),
  ],
  -300,
);

const tree = (lineup: Lineup = full): Tree =>
  JSON.parse(text(encodeLineup(lineup)));
const withChannel = (
  t: Tree,
  index: number,
  change: (c: Tree) => Tree,
): Tree => ({
  ...t,
  channels: t.channels.map((c: Tree, i: number) =>
    i === index ? change(c) : c,
  ),
});
const withSource = (c: Tree, changes: Tree): Tree => ({
  ...c,
  source: { ...c.source, ...changes },
});

const meta = refreshMeta({
  plannedGeneration: 7n,
  collectionPassActedOn: 1_760_000_000_000n,
  plannedLibraries: ["a", "b"],
});

const loaded = (
  lineup: Lineup,
  m = refreshMeta(),
  fileVersion = 3,
): DecodedLineup => ({
  kind: "loaded",
  lineup,
  meta: m,
  fileVersion,
  upgradedRules: 0,
});

test("roundTrip", () => {
  expect(decodeLineup(encodeLineup(full))).toEqual(loaded(full));
});

test("theRefreshersMetaRoundTrips", () => {
  expect(decodeLineup(encodeLineup(full, meta))).toEqual(loaded(full, meta));
  const written = JSON.parse(text(encodeLineup(full, meta))).meta;
  expect(written.plannedGeneration).toBe(7);
  expect(written.collectionPassActedOn).toBe(1_760_000_000_000);
  expect(written.plannedLibraries).toEqual(["a", "b"]);
});

test("anEmptyMetaIsNotWrittenAtAll", () => {
  expect(tree().meta).toBeUndefined();
});

test("aVersionOneFileWithoutMetaStillLoadsWithAnEmptyMeta", () => {
  const old = omit(tree(), "meta");
  const read = loadedOf(decode(old));
  expect(read.meta).toEqual(refreshMeta());
  expect(read.lineup.channels).toHaveLength(full.channels.length);
});

test("metaIsAKnownKeyAndAnythingUnknownAroundOrInsideItIsUnreadable", () => {
  const known = { ...tree(), meta: { plannedGeneration: 5 } };
  expect(decode(known).kind).toBe("loaded");
  const insideIt = { ...tree(), meta: { plannedGeneration: 5, x: 1 } };
  expect(decode(insideIt)).toEqual(unreadable);
  expect(decode({ ...known, anotherNewField: true })).toEqual(unreadable);
  const wrongType = { ...tree(), meta: { collectionPassActedOn: "yesterday" } };
  expect(decode(wrongType)).toEqual(unreadable);
});

test("unfinalisedEmptyLineupRoundTrips", () => {
  const empty = createLineup({
    serverId: SERVER,
    userId: USER,
    catalogVersion: 1,
    utcOffsetMinutes: 60,
    finalised: false,
    channels: [],
  });
  expect(decodeLineup(encodeLineup(empty))).toEqual(loaded(empty));
});

test("theFileSaysVersionThree", () => {
  expect(tree().version).toBe(3);
});

test("newerVersionDecodesAsNewerVersion", () => {
  expect(decode(`{"version":${VERSION + 1},"anything":["new"]}`)).toEqual({
    kind: "newerVersion",
    version: VERSION + 1,
  });
  expect(decode(`{"version":9}`)).toEqual({ kind: "newerVersion", version: 9 });
  expect(decode(`{"version":99999999999999999999999}`)).toEqual({
    kind: "newerVersion",
    version: 2147483647,
  });
});

test("badVersionsAreUnreadable", () => {
  expect(decode("{}")).toEqual(unreadable);
  for (const t of [
    `{"version":0}`,
    `{"version":-1}`,
    `{"version":"1"}`,
    `{"version":1.5}`,
  ]) {
    expect(decode(t)).toEqual(unreadable);
  }
});

test("whatIsNotALineupIsUnreadable", () => {
  for (const t of ["", "not json", "[1]", "null", `{"version":1}`]) {
    expect(decode(t)).toEqual(unreadable);
  }
  expect(decodeLineup(new Uint8Array([0x7b, 0xff, 0x7d]))).toEqual(unreadable);
});

test("unknownKeyAtSameVersionIsUnreadableNotDropped", () => {
  const files: Tree[] = [
    { ...tree(), newField: true },
    withChannel(tree(), 0, (c) => ({ ...c, favourite: true })),
    withChannel(tree(), 0, (c) => withSource(c, { pinned: true })),
    withChannel(tree(), 0, (c) => ({ ...c, state: "archived" })),
    withChannel(tree(), 0, (c) => withSource(c, { kind: "seasonal" })),
  ];
  for (const file of files) expect(decode(file)).toEqual(unreadable);
});

test("aMissingFieldIsUnreadable", () => {
  const noNumber = withChannel(tree(), 0, (c) => omit(c, "numberOverride"));
  expect(decode(noNumber)).toEqual(unreadable);
  const noOffset = omit(tree(), "utcOffsetMinutes");
  expect(decode(noOffset)).toEqual(unreadable);
});

test("brokenLineupInvariantsAreUnreadable", () => {
  const duplicate = withChannel(tree(), 1, (c) => ({
    ...c,
    defaultNumber: 10,
  }));
  expect(decode(duplicate)).toEqual(unreadable);
  expect(decode({ ...tree(), serverId: "../x" })).toEqual(unreadable);
  expect(decode({ ...tree(), utcOffsetMinutes: 7 })).toEqual(unreadable);
});

const NOT_RULES = `{"formatVersion":1}`;

test("oneBadChannelKeepsTheRest", () => {
  let file = withChannel(tree(), 0, (c) => withSource(c, { rules: NOT_RULES }));
  file = withChannel(file, 1, (c) => withSource(c, { maxRating: "PG-14" }));
  file = withChannel(file, 5, (c) => ({ ...c, source: 42 }));
  const read = loadedOf(decode(file)).lineup;
  expect(read.channels).toHaveLength(full.channels.length);
  const bad = new Set([
    "starter:toons",
    "leftovers:kids-odds-and-ends",
    "custom-1",
  ]);
  for (const was of full.channels) {
    const now = read.channels.find((c) => c.id.value === was.id.value);
    if (bad.has(was.id.value)) {
      expect(now?.source.kind).toBe("unusable");
      expect(now).toEqual({ ...was, source: now?.source });
    } else {
      expect(now).toEqual(was);
    }
  }
});

// A source that is `levels` arrays deep.
const nested = (levels: number): unknown => {
  let inner: unknown = [];
  for (let i = 1; i < levels; i++) inner = [inner];
  return inner;
};

test("aSourceNestedPastThirtyTwoLevelsIsUnusableAndNotKept", () => {
  const file = withChannel(tree(), 0, (c) => ({ ...c, source: nested(33) }));
  const read = loadedOf(decode(file)).lineup;
  expect(read.channels[0]?.source).toEqual({
    kind: "unusable",
    rawJson: "null",
  });
  expect(read.channels).toHaveLength(full.channels.length);
});

test("aSourceNestedThirtyTwoLevelsIsStillKeptVerbatim", () => {
  const file = withChannel(tree(), 0, (c) => ({ ...c, source: nested(32) }));
  const read = loadedOf(decode(file)).lineup;
  expect(read.channels[0]?.source).toEqual({
    kind: "unusable",
    rawJson: JSON.stringify(nested(32)),
  });
});

test("absurdNestingIsUnreadableNotAThrow", () => {
  const deep = "[".repeat(200_000);
  expect(decode(deep)).toEqual(unreadable);
  expect(decode(`{"version":1,"channels":` + deep)).toEqual(unreadable);
});

test("rulesThatNeedANewerAppAreUnusableNotUnreadable", () => {
  const newer = `{"formatVersion":7,"seed":"1","sources":[{"type":"genre","name":"Comedy"}]}`;
  const file = withChannel(tree(), 0, (c) => withSource(c, { rules: newer }));
  const read = loadedOf(decode(file)).lineup;
  expect(read.channels[0]?.source.kind).toBe("unusable");
});

const customWith = (rulesText: string) =>
  withChannel(tree(), 0, (c) => ({
    ...c,
    source: { kind: "custom", rules: rulesText },
  }));
const version2Head = `{"formatVersion":2,"seed":"1","sources":[{"type":"genre","name":"Comedy"}]`;

test.each([
  ["-1", 18446744073709551615n],
  ["-9223372036854775808", 9223372036854775808n],
])(
  "a stored channel saved with the signed seed %s is read with the same bits unsigned",
  (signed, seed) => {
    const t = `{"formatVersion":1,"seed":"${signed}","sources":[{"type":"genre","name":"Comedy"}],"timing":{"broadcastDay":{"utcOffsetMinutes":0}}}`;
    const first = loadedOf(decode(customWith(t))).lineup;
    const source = first.channels[0]?.source;
    expect(source?.kind === "custom" && source.rules.seed).toBe(seed);
    expect(loadedOf(decodeLineup(encodeLineup(first))).lineup).toEqual(first);
  },
);

test.each(["-9223372036854775809", "-0", "-01", "- 1"])(
  "a stored channel with the seed %s stays unusable",
  (seed) => {
    const t = `{"formatVersion":1,"seed":"${seed}","sources":[{"type":"genre","name":"Comedy"}],"timing":{"broadcastDay":{"utcOffsetMinutes":0}}}`;
    const read = loadedOf(decode(customWith(t))).lineup;
    expect(read.channels[0]?.source.kind).toBe("unusable");
  },
);

test("a starter's rules and previous rules with a signed seed are both repaired", () => {
  const t = `{"formatVersion":1,"seed":"-2","sources":[{"type":"genre","name":"Comedy"}],"timing":{"broadcastDay":{"utcOffsetMinutes":0}}}`;
  const file = withChannel(tree(), 0, (c) =>
    withSource(c, { rules: t, previousRules: t, rulesFromMs: 1 }),
  );
  const source = loadedOf(decode(file)).lineup.channels[0]?.source;
  expect(source?.kind === "starter" && source.rules.seed).toBe(
    18446744073709551614n,
  );
  expect(source?.kind === "starter" && source.previousRules?.seed).toBe(
    18446744073709551614n,
  );
});

test("checkChannelRules refuses a seed the reader could not read back", () => {
  const good = rules("Mine", [tag("mine")]);
  for (const seed of [-1n, 1n << 64n]) {
    expect(() => checkChannelRules({ ...good, seed })).toThrow("seed must be");
  }
});

test("rulesThatUseAVersion2FeatureAreUsableAndRoundTrip", () => {
  const utc = `"timing":{"broadcastDay":{"utcOffsetMinutes":0}}`;
  const texts = [
    `${version2Head},"ordering":{"mode":"rotation"},"timing":{"broadcastDay":{"utcOffsetMinutes":0}}}`,
    `${version2Head},"filters":{},"timing":{"broadcastDay":{"utcOffsetMinutes":0}}}`,
    `{"formatVersion":2,"seed":"1","sources":[{"type":"item","id":"${"a".repeat(32)}"}],${utc}}`,
    `${version2Head},"ordering":{"mode":"shuffle","caps":{"series":2}},${utc}}`,
    `${version2Head},"ordering":{"mode":"inOrder"},${utc}}`,
    `${version2Head},"filters":{"genres":["Drama"],"years":{"from":1990,"to":1999},` +
      `"runtime":{"minMinutes":60,"maxMinutes":180},"kind":"movie"},${utc}}`,
    `${version2Head},"exclusions":[{"type":"item","id":"${"b".repeat(32)}"}],${utc}}`,
    `${version2Head},"ordering":{"mode":"rotation","caps":{"series":2,"film":4}},${utc}}`,
  ];
  for (const t of texts) {
    const first = loadedOf(decode(customWith(t))).lineup;
    const source = first.channels[0]?.source;
    expect(source?.kind).toBe("custom");
    expect(source?.kind === "custom" && source.rules.formatVersion).toBe(2);
    const second = loadedOf(decodeLineup(encodeLineup(first))).lineup;
    expect(second).toEqual(first);
  }
});

test("aStarterChannelThatNeedsVersion2IsUsable", () => {
  const t = `${version2Head},"ordering":{"mode":"inOrder"},"timing":{"broadcastDay":{"utcOffsetMinutes":0}}}`;
  const file = withChannel(tree(), 0, (c) => withSource(c, { rules: t }));
  const first = loadedOf(decode(file)).lineup;
  expect(first.channels[0]?.source.kind).toBe("starter");
});

const version3Text =
  `{"formatVersion":3,"seed":"1",` +
  `"sources":[{"type":"studio","name":"Studio A"},{"type":"genre","name":"Comedy"}],` +
  `"ordering":{"mode":"curated","repeatGapMinutes":120},"filters":{"tags":["tag a"]},` +
  `"timing":{"broadcastDay":{"utcOffsetMinutes":0}}}`;

const beforeTheGate = (b: Uint8Array) =>
  loadedOf(decodeLineup(b, false)).lineup;

test("aStarterWithV3RulesIsUsable", () => {
  // Before the format 4 gate the rules come out as written; past it, these (a studio source) say 4.
  const file = withChannel(tree(), 0, (c) =>
    withSource(c, { rules: version3Text }),
  );
  const first = beforeTheGate(bytes(JSON.stringify(file)));
  const s = first.channels[0]?.source as ChannelSourceStarter;
  expect(s.kind).toBe("starter");
  expect(s.rules.formatVersion).toBe(3);
  expect(beforeTheGate(encodeLineup(first))).toEqual(first);
  const custom = beforeTheGate(bytes(JSON.stringify(customWith(version3Text))));
  const cs = custom.channels[0]?.source;
  expect(cs?.kind === "custom" && cs.rules.formatVersion).toBe(3);
  const upgraded = loadedOf(decode(file)).lineup;
  const us = upgraded.channels[0]?.source as ChannelSourceStarter;
  expect(us.rules.formatVersion).toBe(4);
});

test("aFourthToSeventhVersionRulesFileIsUsableAndAnEighthStaysUnusable", () => {
  for (const version of [4, 5, 6, 7]) {
    const t = version3Text.replace(
      '"formatVersion":3',
      `"formatVersion":${version}`,
    );
    const file = withChannel(tree(), 0, (c) => withSource(c, { rules: t }));
    const read = loadedOf(decode(file)).lineup;
    const s = read.channels[0]?.source as ChannelSourceStarter;
    expect(s.rules.formatVersion).toBe(version);
  }
  const eighth = version3Text.replace('"formatVersion":3', '"formatVersion":8');
  const newer = withChannel(tree(), 0, (c) => withSource(c, { rules: eighth }));
  expect(loadedOf(decode(newer)).lineup.channels[0]?.source.kind).toBe(
    "unusable",
  );
});

// The path an older build takes with rules one version past what it reads: a stored starter and custom channel with such
// rules are kept as unusable, with their ID, numbers, name and state, and the file comes back byte for byte.
test("aChannelWithNewerRulesIsKeptAsUnusableAndRoundTripsByteForByte", () => {
  const next = RULES_LIMITS.SUPPORTED_FORMAT_VERSION + 1;
  const stored = lineupOf([
    copyLineupChannel(
      starter("laughs", 110, "userHidden", rules("Laughs", [genre("Comedy")])),
      { numberOverride: 111, nameOverride: "Our laughs" },
    ),
    copyLineupChannel(
      channel(
        "custom-1",
        600,
        "on",
        customSource(rules("Mine", [tag("mine")])),
      ),
      { numberOverride: 601, nameOverride: "My channel" },
    ),
  ]);
  const current = text(encodeLineup(stored));
  // The rules are held as JSON strings, written by the rules codec: `\"formatVersion\": 1`.
  const one = '\\"formatVersion\\": 1,';
  expect(current.split(one).length - 1).toBe(2);
  const fixture = current.split(one).join(`\\"formatVersion\\": ${next},`);

  const read = loadedOf(decodeLineup(bytes(fixture))).lineup;
  expect(read.channels).toHaveLength(stored.channels.length);
  stored.channels.forEach((was, i) => {
    const now = read.channels[i];
    expect(now?.source.kind).toBe("unusable");
    expect(now).toEqual({ ...was, source: now?.source });
  });
  expect(text(encodeLineup(read))).toBe(fixture);
});

test("aVersion2FileWithNoVersion2FeatureStaysUsable", () => {
  const t = `${version2Head},"timing":{"broadcastDay":{"utcOffsetMinutes":0}}}`;
  const read = loadedOf(decode(customWith(t))).lineup;
  expect(read.channels[0]?.source.kind).toBe("custom");
});

test("unusableRoundTripsVerbatim", () => {
  // Odd spacing, a duplicate key and a newer format: the rules text must come back exactly as it was.
  const rulesText = '{ "formatVersion" : 4,\n  "x": [1,  2], "x": "é" }';
  const file = withChannel(tree(), 0, (c) =>
    withSource(c, { rules: rulesText, edited: false }),
  );
  const first = loadedOf(decode(file)).lineup;
  const source = first.channels[0]?.source;
  if (source?.kind !== "unusable") throw new Error("expected unusable");
  const again = encodeLineup(first);
  const second = loadedOf(decodeLineup(again)).lineup;
  const s2 = second.channels[0]?.source;
  expect(s2?.kind === "unusable" && s2.rawJson).toBe(source.rawJson);
  expect(text(again)).toContain(source.rawJson);
  expect(JSON.parse(text(again)).channels[0].source.rules).toBe(rulesText);
  expect(first).toEqual(second);
});

test("aVersionOneFileReadsWithNoExtrasBoundary", () => {
  const m = refreshMeta({
    plannedGeneration: 4n,
    collectionPassActedOn: 5n,
    plannedLibraries: ["a"],
  });
  const t = text(encodeLineup(full, m));
  const one = t.replace('"version":3', '"version":1');
  expect(one).not.toBe(t);

  const read = loadedOf(decode(one));

  // An older file has no viewer choices: they are inferred from the state and the overrides.
  const inferred: Lineup = {
    ...full,
    viewerChoicesKnown: false,
    channels: full.channels.map((c) =>
      copyLineupChannel(c, {
        viewerChoice:
          c.state === "userHidden" ||
          c.numberOverride !== null ||
          c.nameOverride !== null
            ? "touched"
            : "none",
      }),
    ),
  };
  expect(read.lineup).toEqual(inferred);
  expect(read.meta).toEqual(m);
  expect(read.meta.extrasFromMs).toBeNull();
  expect(read.fileVersion).toBe(1);
  expect(loadedOf(decodeLineup(encodeLineup(full))).fileVersion).toBe(
    BASE_VERSION,
  );
});

test("aVersionOneFileWithAnExtrasBoundaryIsUnreadable", () => {
  const t = text(encodeLineup(full, refreshMeta({ extrasFromMs: 5n })));
  expect(decode(t.replace('"version":3', '"version":1'))).toEqual(unreadable);
});

test("extrasFromRoundTrips", () => {
  for (const boundary of [-9223372036854775808n, 0n, 1_792_000_000_000n]) {
    const m = refreshMeta({ plannedGeneration: 1n, extrasFromMs: boundary });
    expect(
      loadedOf(decodeLineup(encodeLineup(full, m))).meta.extrasFromMs,
    ).toBe(boundary);
  }
  const only = refreshMeta({ extrasFromMs: -9223372036854775808n });
  expect(loadedOf(decodeLineup(encodeLineup(full, only))).meta).toEqual(only);
});
