// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { channelId } from "../../../model/channelId";
import {
  channel,
  genre,
  leftovers,
  lineupFileFixture,
  lineupOf,
  rules,
  starter,
  studio,
  tag,
  SERVER,
  USER,
} from "../../../testing/lineupCodecFixtures";
import { filtersOf, orderingOf } from "../../../testing/snapshots";
import type { ChannelRules } from "../../../rules/types";
import {
  BASE_VERSION,
  decodeLineup,
  encodeLineup,
  MOVED_VERSION,
  NO_NUMBER_VERSION,
  VERSION,
  type DecodedLineup,
} from "../lineupCodec";
import {
  copyLineupChannel,
  createLineup,
  customSource,
  SHELF_REASONS,
  starterSource,
  type ChannelSourceStarter,
  type Lineup,
  type LineupChannel,
} from "../lineup";
import { MovedNotice, movedNotice } from "../movedNotice";
import { refreshMeta } from "../refreshMeta";

// Ported from LineupCodecV3Test, LineupCodecV4Test, LineupCodecV5Test, LineupCodecV6Test, LineupCodecV7Test,
// LineupCodecFormat4Test and LineupCodecMovedTest at the reference pin. What each leaves out, and why, is in the
// commit message; `repairs` and `RulesFormats` have no Vega counterpart at this step.

type Tree = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const omit = (o: Tree, key: string): Tree => {
  const copy = { ...o };
  delete copy[key];
  return copy;
};
const text = (b: Uint8Array) => new TextDecoder().decode(b);
const bytes = (t: string | Tree) =>
  new TextEncoder().encode(typeof t === "string" ? t : JSON.stringify(t));
const decode = (t: string | Tree) => decodeLineup(bytes(t));
const loaded = (d: DecodedLineup) => {
  if (d.kind !== "loaded") throw new Error(`expected loaded, got ${d.kind}`);
  return d;
};
const unreadable: DecodedLineup = { kind: "unreadable" };
const treeOf = (b: Uint8Array): Tree => JSON.parse(text(b));
const versionOf = (b: Uint8Array): number => treeOf(b).version;
const tree = (lineup: Lineup, meta = refreshMeta()): Tree =>
  treeOf(encodeLineup(lineup, meta));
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
const expected = (
  lineup: Lineup,
  meta = refreshMeta(),
  fileVersion = BASE_VERSION,
): DecodedLineup => ({
  kind: "loaded",
  lineup,
  meta,
  fileVersion,
  upgradedRules: 0,
});

/* ------------------------------------------------------------------------------------------------------------- */
/* LineupCodecV3Test                                                                                              */
/* ------------------------------------------------------------------------------------------------------------- */

describe("version 3 (LineupCodecV3Test)", () => {
  const old = rules("Old", [genre("Drama")]);
  const current = rules("Current", [genre("Comedy")]);
  const custom = () => customSource(rules("Mine", [tag("mine")]));

  const starterChannel = (key: string, number: number, previous = false) =>
    channel(
      `starter:${key}`,
      number,
      "on",
      starterSource({
        recipeKey: key,
        edited: false,
        rules: current,
        previousRules: previous ? old : null,
        rulesFromMs: previous ? 5_000n : null,
      }),
    );

  test("aVersionTwoFileReadsWithChoicesUnknown", () => {
    const lineup = lineupOf([
      starterChannel("plain", 110),
      copyLineupChannel(starterChannel("hidden", 111), { state: "userHidden" }),
      copyLineupChannel(starterChannel("renumbered", 112), {
        numberOverride: 150,
      }),
      copyLineupChannel(starterChannel("renamed", 113), {
        nameOverride: "Mine",
      }),
    ]);
    const two = text(encodeLineup(lineup)).replace(
      '"version":3',
      '"version":2',
    );

    const read = loaded(decode(two));

    expect(read.fileVersion).toBe(2);
    expect(read.lineup.viewerChoicesKnown).toBe(false);
    expect(read.lineup.channels.map((c) => c.chosenByViewer)).toEqual([
      false,
      true,
      true,
      true,
    ]);
    expect(read.lineup.useMyCollections).toBe(true);
    expect(read.lineup.curationBasis).toBeNull();
    expect(
      read.lineup.channels.every(
        (c) => c.leavesAtMs === null && c.shelfReason === null,
      ),
    ).toBe(true);
  });

  test("aVersionTwoFileWithAVersionThreeFieldIsUnreadable", () => {
    const lineup = {
      ...lineupOf([starterChannel("a", 110), starterChannel("b", 111)]),
      useMyCollections: false,
    };
    const t = text(encodeLineup(lineup)).replace('"version":3', '"version":2');
    expect(decode(t)).toEqual(unreadable);
    const withPrevious = lineupOf([starterChannel("a", 110, true)]);
    const previousText = text(encodeLineup(withPrevious)).replace(
      '"version":3',
      '"version":2',
    );
    expect(decode(previousText)).toEqual(unreadable);
  });

  // The meta field `replanFromMs` came with version 3: an older file that has it was not written by this app.
  test("aVersionOneOrTwoFileWithAReplanBoundaryIsUnreadable", () => {
    const lineup = lineupOf([starterChannel("a", 110)]);
    const meta = refreshMeta({
      plannedGeneration: 4n,
      collectionPassActedOn: 5n,
      plannedLibraries: ["library-1"],
      replanFromMs: 9_000n,
    });
    const three = tree(lineup, meta);
    expect(loaded(decode(three)).meta).toEqual(meta);
    for (const version of [1, 2]) {
      const older = { ...three, version };
      expect(decode(older)).toEqual(unreadable);
      // Without it, the same file reads.
      const metaWithout = omit(three.meta, "replanFromMs");
      const read = loaded(decode({ ...older, meta: metaWithout }));
      expect(read.lineup).toEqual({ ...lineup, viewerChoicesKnown: false });
      expect(read.meta.replanFromMs).toBeNull();
    }
  });

  test("everyNewFieldRoundTrips", () => {
    const a = copyLineupChannel(starterChannel("a", 110, true), {
      viewerChoice: "touched",
      leavesAtMs: 9_000n,
    });
    const b = copyLineupChannel(starterChannel("b", 111), {
      state: "shelf",
      shelfReason: "belowCap",
    });
    const lineup: Lineup = {
      ...lineupOf([a, b]),
      useMyCollections: false,
      curationBasis: { fromMs: 7_000n, on: new Set([a.id]), household: true },
      viewerChoicesKnown: false,
    };

    expect(decode(text(encodeLineup(lineup)))).toEqual(expected(lineup));
    for (const reason of SHELF_REASONS) {
      const one = lineupOf([copyLineupChannel(b, { shelfReason: reason })]);
      // NoNumber is the one reason that needs a newer file version than the default.
      const fileVersion =
        reason === "noNumber" ? NO_NUMBER_VERSION : BASE_VERSION;
      expect(decodeLineup(encodeLineup(one))).toEqual(
        expected(one, refreshMeta(), fileVersion),
      );
    }
    const plain = lineupOf([starterChannel("c", 110)]);
    expect(decodeLineup(encodeLineup(plain))).toEqual(expected(plain));
  });

  test("unknownBasisIdsAreDropped", () => {
    const a = starterChannel("a", 110);
    const lineup: Lineup = {
      ...lineupOf([a]),
      curationBasis: { fromMs: 1n, on: new Set([a.id]), household: false },
    };
    const file = {
      ...tree(lineup),
      curationBasis: {
        fromMs: 1,
        on: ["starter:a", "starter:gone", ""],
        household: false,
      },
    };

    const read = loaded(decode(file)).lineup;

    expect([...(read.curationBasis?.on ?? [])].map((id) => id.value)).toEqual([
      "starter:a",
    ]);
  });

  test("shelfReasonOnANonStarterIsIgnoredAndALeaveOnACustomChannelIsKept", () => {
    const lineup = lineupOf([
      starterChannel("a", 110),
      channel("custom-1", 600, "on", custom()),
    ]);
    const file = withChannel(tree(lineup), 1, (c) => ({
      ...c,
      leavesAtMs: 5,
      shelfReason: "empty",
    }));

    const read = loaded(decode(file)).lineup.channels[1] as LineupChannel;

    expect(read.leavesAtMs).toBe(5n);
    expect(read.shelfReason).toBeNull();
    expect(read).toEqual(
      copyLineupChannel(lineup.channels[1] as LineupChannel, {
        leavesAtMs: 5n,
      }),
    );
  });

  test("aCustomChannelsLeaveRoundTripsAndALeftoversChannelsIsDropped", () => {
    const lineup = lineupOf([
      copyLineupChannel(channel("custom-1", 600, "on", custom()), {
        leavesAtMs: 5n,
      }),
      leftovers("odds-and-ends", 199, null),
    ]);
    expect(decode(text(encodeLineup(lineup)))).toEqual(expected(lineup));

    const file = withChannel(tree(lineup), 1, (c) => ({ ...c, leavesAtMs: 5 }));

    expect(loaded(decode(file)).lineup.channels[1]?.leavesAtMs).toBeNull();
  });

  test("previousRulesNeedTheirBoundary", () => {
    const lineup = lineupOf([starterChannel("a", 110, true)]);
    const noBoundary = withChannel(tree(lineup), 0, (c) => {
      return { ...c, source: omit(c.source, "rulesFromMs") };
    });
    const noRules = withChannel(tree(lineup), 0, (c) => {
      return { ...c, source: omit(c.source, "previousRules") };
    });
    for (const t of [noBoundary, noRules]) {
      const s = loaded(decode(t)).lineup.channels[0]
        ?.source as ChannelSourceStarter;
      expect(s.kind).toBe("starter");
      expect(s.previousRules).toBeNull();
      expect(s.rulesFromMs).toBeNull();
      expect(s.rules).toEqual(current);
    }
  });

  test("anUnreadablePreviousRulesKeepsTheCurrentRules", () => {
    const lineup = lineupOf([starterChannel("a", 110, true)]);
    for (const bad of [`{"formatVersion":1}`, "not json", 4]) {
      const file = withChannel(tree(lineup), 0, (c) => ({
        ...c,
        source: { ...c.source, previousRules: bad },
      }));
      const s = loaded(decode(file)).lineup.channels[0]
        ?.source as ChannelSourceStarter;
      expect(s.kind).toBe("starter");
      expect(s.rules).toEqual(current);
      expect(s.previousRules).toBeNull();
      expect(s.rulesFromMs).toBeNull();
    }
  });

  test("basisOnIsWrittenSorted", () => {
    const channels = ["c", "a", "b"].map((k, i) => starterChannel(k, 110 + i));
    const lineup: Lineup = {
      ...lineupOf(channels),
      curationBasis: {
        fromMs: 1n,
        on: new Set(channels.map((c) => c.id)),
        household: true,
      },
    };
    expect(tree(lineup).curationBasis.on).toEqual([
      "starter:a",
      "starter:b",
      "starter:c",
    ]);
  });

  test("anUnknownShelfReasonOnANonStarterIsIgnoredButNotOnAStarter", () => {
    const lineup = lineupOf([
      starterChannel("a", 110),
      channel("custom-1", 600, "on", custom()),
    ]);
    const odd = "someFutureReason";

    const onCustom = withChannel(tree(lineup), 1, (c) => ({
      ...c,
      shelfReason: odd,
    }));
    expect(loaded(decode(onCustom)).lineup).toEqual(lineup);

    const onStarter = withChannel(tree(lineup), 0, (c) => ({
      ...c,
      shelfReason: odd,
    }));
    expect(decode(onStarter)).toEqual(unreadable);
  });

  // A new ShelfReason value (or any schema change) is a new file version: older apps must see NewerVersion.
  test("theShelfReasonsArePinnedToTheFileVersion", () => {
    expect([...SHELF_REASONS]).toEqual([
      "empty",
      "tooThin",
      "belowCap",
      "noNumber",
      "optIn",
    ]);
    expect(VERSION).toBe(8);
  });

  test("aVersionFiveFileIsNewer", () => {
    expect(
      decode(`{"version":${VERSION + 1},"useMyCollections":false}`),
    ).toEqual({
      kind: "newerVersion",
      version: VERSION + 1,
    });
  });
});

/* ------------------------------------------------------------------------------------------------------------- */
/* LineupCodecV4Test (the parts that need no repair record)                                                       */
/* ------------------------------------------------------------------------------------------------------------- */

describe("version 4 (LineupCodecV4Test)", () => {
  const lineup = lineupOf([
    starter("laughs", 1, "on", rules("Laughs", [genre("Comedy")])),
    leftovers("odds-and-ends", 199, null),
  ]);
  const meta = refreshMeta({
    plannedGeneration: 4n,
    collectionPassActedOn: 5n,
    plannedLibraries: ["lib-a"],
    extrasFromMs: 6n,
  });
  const v4 = lineupFileFixture("lineup-v4-repairs.json");

  test("noRepairs_writesVersion3", () => {
    const plain = encodeLineup(lineup, meta);
    expect(versionOf(plain)).toBe(3);
    expect(treeOf(plain).repairs).toBeUndefined();
    expect(decodeLineup(plain)).toEqual(expected(lineup, meta, 3));
  });

  test("repairsKeyInV3File_isUnreadable", () => {
    for (const version of [1, 2, 3]) {
      expect(decode({ ...treeOf(v4), version })).toEqual(unreadable);
    }
  });

  test("aVersion5File_isNewer", () => {
    const newer = VERSION + 1;
    expect(decode({ ...treeOf(v4), version: newer })).toEqual({
      kind: "newerVersion",
      version: newer,
    });
  });

  test("aV4FileWithEmptyRepairsObject_loadsWithItsFileVersion", () => {
    const read = loaded(decode({ ...treeOf(v4), repairs: {} }));
    expect(read.fileVersion).toBe(4);
    expect(read.lineup).toEqual(lineup);
  });

  test("aNullRepairsKeyInAnOlderFile_isUnreadable", () => {
    const root = treeOf(encodeLineup(lineup, meta));
    for (const version of [1, 2, 3]) {
      expect(decode({ ...root, version, repairs: null })).toEqual(unreadable);
    }
  });

  // The Fire app's frozen v4 file: this app reads the lineup and meta and leaves the record to the device that kept it.
  test("anExistingV4FileWithRepairsStillLoads", () => {
    const read = loaded(decodeLineup(v4));
    expect(read.fileVersion).toBe(4);
    expect(read.lineup).toEqual(lineup);
    expect(read.meta).toEqual(meta);
  });
});

/* ------------------------------------------------------------------------------------------------------------- */
/* LineupCodecV5Test                                                                                              */
/* ------------------------------------------------------------------------------------------------------------- */

describe("version 5 (LineupCodecV5Test)", () => {
  const comedy = rules("Laughs", [genre("Comedy")]);
  const crime = rules("Whodunit", [genre("Crime")]);
  const added = copyLineupChannel(starter("laughs", 110, "on", comedy), {
    viewerChoice: "added",
  });
  const plain = starter("whodunit", 210, "on", crime);
  const lineup = lineupOf([added, plain]);
  const customChannel = copyLineupChannel(
    channel("custom:mine", 600, "on", customSource(crime)),
    { viewerChoice: "touched" },
  );
  const addedOn = (t: Tree, index: number): Tree =>
    withChannel(t, index, (c) => ({ ...c, addedByViewer: true }));

  test("theGoldenVersion5FileHoldsTheMarkBesideChosenByViewer", () => {
    const golden = lineupFileFixture("lineup-file-v5-added.json");

    expect(text(encodeLineup(lineup))).toBe(text(golden));
    const read = loaded(decodeLineup(golden));
    expect(read.fileVersion).toBe(5);
    expect(read.lineup).toEqual(lineup);
    expect(read.lineup.channels.map((c) => c.viewerChoice)).toEqual([
      "added",
      "none",
    ]);
    expect(text(encodeLineup(read.lineup, read.meta))).toBe(text(golden));
    const t = treeOf(golden);
    expect(t.channels[0].chosenByViewer).toBe(true);
    expect(t.channels[0].addedByViewer).toBe(true);
    expect(t.channels[1].addedByViewer).toBeUndefined();
  });

  test("theVersionIsTheHighestAnyFeatureNeeds", () => {
    expect(versionOf(encodeLineup(lineupOf([plain])))).toBe(3);
    expect(versionOf(encodeLineup(lineup))).toBe(5);
    const both = loaded(decodeLineup(encodeLineup(lineup)));
    expect(both.lineup).toEqual(lineup);
  });

  test("aVersion5FileWithNoMarksLeftLoadsAndTheNextSaveWritesVersion3", () => {
    const cleared = withChannel(tree(lineup), 0, (c) => {
      return omit(c, "addedByViewer");
    });

    const read = loaded(decode(cleared));

    expect(read.fileVersion).toBe(5);
    expect(read.lineup.channels[0]?.viewerChoice).toBe("touched");
    expect(versionOf(encodeLineup(read.lineup))).toBe(3);
  });

  test("aVersion4FileWithRepairsStillLoadsAfterTheBump", () => {
    expect(
      loaded(decodeLineup(lineupFileFixture("lineup-v4-repairs.json")))
        .fileVersion,
    ).toBe(4);
  });

  test("theKeyBelowVersion5IsUnreadable", () => {
    const five = tree(lineup);
    for (const version of [1, 2, 3, 4]) {
      expect(decode({ ...five, version })).toEqual(unreadable);
    }
  });

  // The raw field is checked before the holder rule: a channel that could not hold the mark still makes a file below
  // version 5 unreadable.
  test("theKeyBelowVersion5IsUnreadableOnAChannelThatCannotHoldIt", () => {
    const three = tree(lineupOf([plain, customChannel]));
    expect(decode(addedOn(three, 1))).toEqual(unreadable);
    expect(three.version).toBe(3);
  });

  test("theKeyMustBeTrue", () => {
    const five = tree(lineup);
    for (const value of [false, null, "true", 1, {}]) {
      const file = withChannel(five, 0, (c) => ({
        ...c,
        addedByViewer: value,
      }));
      expect(decode(file)).toEqual(unreadable);
    }
    // On a channel that cannot hold it, too: checked before the holder rule.
    const onPlain = withChannel(five, 1, (c) => ({
      ...c,
      addedByViewer: false,
    }));
    expect(decode(onPlain)).toEqual(unreadable);
  });

  test("theKeyOnAChannelThatCannotHoldItIsDroppedQuietly", () => {
    const edited = (() => {
      const base = starter("edited", 120, "on", comedy);
      return copyLineupChannel(base, {
        source: { ...(base.source as ChannelSourceStarter), edited: true },
        viewerChoice: "touched",
      });
    })();
    const leftoversChannel = copyLineupChannel(
      leftovers("odds-and-ends", 199, null),
      {
        viewerChoice: "touched",
      },
    );
    const three = tree(
      lineupOf([added, edited, customChannel, leftoversChannel]),
    );
    for (const index of [1, 2, 3]) {
      const file = addedOn({ ...three, version: 5 }, index);
      const read = loaded(decode(file));
      expect(read.lineup.channels[index]?.viewerChoice).toBe("touched");
      // The next save writes it as an ordinary choice and, with the one mark left, version 5.
      expect(versionOf(encodeLineup(read.lineup))).toBe(5);
    }
  });

  // With the mark dropped and no other, the next save is version 3 again.
  test("aDroppedKeyLeavesNothingForVersion5", () => {
    const three = tree(lineupOf([plain, customChannel]));
    const read = loaded(decode(addedOn({ ...three, version: 5 }, 1)));
    expect(read.fileVersion).toBe(5);
    expect(versionOf(encodeLineup(read.lineup))).toBe(3);
  });

  test("theKeyWithoutChosenByViewerIsUnreadable", () => {
    const file = withChannel(tree(lineup), 0, (c) => {
      return omit(c, "chosenByViewer");
    });
    expect(decode(file)).toEqual(unreadable);
  });

  // A starter this app cannot read (its rules need a newer app) keeps the mark, so the next save writes the file as it was.
  test("anUnusableStarterKeepsItsMarkAndWritesBackByteForByte", () => {
    const file = lineupFileFixture("lineup-file-v5-unusable-added.json");
    const read = loaded(decodeLineup(file));
    const first = read.lineup.channels[0] as LineupChannel;
    expect(first.source.kind).toBe("unusable");
    expect(first.viewerChoice).toBe("added");
    expect(text(encodeLineup(read.lineup, read.meta))).toBe(text(file));
  });

  test("anUnusableEditedStarterDropsTheMark", () => {
    const file = treeOf(
      lineupFileFixture("lineup-file-v5-unusable-added.json"),
    );
    const edited = withChannel(file, 0, (c) => ({
      ...c,
      source: { ...c.source, edited: true },
    }));
    expect(loaded(decode(edited)).lineup.channels[0]?.viewerChoice).toBe(
      "touched",
    );
  });

  test("aSourceNestedTooDeepCannotHoldTheMark", () => {
    let deep: unknown = 1;
    for (let i = 0; i < 40; i++) deep = { a: deep };
    const file = withChannel(tree(lineup), 0, (c) => ({ ...c, source: deep }));
    const read = loaded(decode(file));
    expect(read.lineup.channels[0]?.source.kind).toBe("unusable");
    expect(read.lineup.channels[0]?.viewerChoice).toBe("touched");
  });

  // decode(encode(x)) keeps the mark for every source that can hold it, and is a Touched for every one that cannot.
  test("theMarkRoundTripsForEverySourceType", () => {
    const unusable = (edited: boolean) =>
      `{"kind":"starter","recipeKey":"x","edited":${edited},"rules":"newer"}`;
    const plainSource = plain.source as ChannelSourceStarter;
    const cases: [LineupChannel["source"], "added" | "touched"][] = [
      [plainSource, "added"],
      [{ ...plainSource, edited: true }, "touched"],
      [customSource(comedy), "touched"],
      [
        { kind: "leftovers", recipeKey: "odds-and-ends", maxRating: null },
        "touched",
      ],
      [{ kind: "unusable", rawJson: unusable(false) }, "added"],
      [{ kind: "unusable", rawJson: unusable(true) }, "touched"],
      [
        { kind: "unusable", rawJson: `{"kind":"custom","rules":"newer"}` },
        "touched",
      ],
    ];
    for (const [source, want] of cases) {
      const one = lineupOf(
        [channel("starter:t", 300, "on", source)].map((c) =>
          copyLineupChannel(c, { viewerChoice: "added" }),
        ),
      );
      const read = loaded(decodeLineup(encodeLineup(one)));
      expect(read.lineup.channels[0]?.viewerChoice).toBe(want);
      expect(read.fileVersion).toBe(want === "added" ? 5 : 3);
    }
  });
});

/* ------------------------------------------------------------------------------------------------------------- */
/* LineupCodecV6Test                                                                                              */
/* ------------------------------------------------------------------------------------------------------------- */

describe("version 6 (LineupCodecV6Test)", () => {
  const comedy = rules("Laughs", [genre("Comedy")]);
  const crime = rules("Whodunit", [genre("Crime")]);
  const laughs = starter("laughs", 110, "shelf", comedy);
  const shelved = (reason: LineupChannel["shelfReason"]) =>
    copyLineupChannel(laughs, { shelfReason: reason });
  const plain = starter("whodunit", 210, "on", crime);

  test("noNumberRoundTripsAtVersion6", () => {
    const lineup = lineupOf([shelved("noNumber"), plain]);
    const b = encodeLineup(lineup);

    expect(versionOf(b)).toBe(6);
    expect(treeOf(b).channels[0].shelfReason).toBe("noNumber");
    const read = loaded(decodeLineup(b));
    expect(read.fileVersion).toBe(6);
    expect(read.lineup).toEqual(lineup);
  });

  test("aLineupWithoutNoNumberIsStillWrittenAtTheLowestVersion", () => {
    const added = copyLineupChannel(plain, { viewerChoice: "added" });
    expect(
      versionOf(encodeLineup(lineupOf([shelved("belowCap"), plain]))),
    ).toBe(3);
    expect(versionOf(encodeLineup(lineupOf([added])))).toBe(5);
    // The highest any feature needs: NoNumber with the others still holds them all.
    expect(
      versionOf(encodeLineup(lineupOf([shelved("noNumber"), added]))),
    ).toBe(6);
  });

  test("noNumberInAFileBelowVersion6IsUnreadable", () => {
    const six = tree(lineupOf([shelved("noNumber"), plain]));
    for (const version of [3, 4, 5]) {
      expect(decode({ ...six, version })).toEqual(unreadable);
    }
  });

  test("theOldBelowCapStillReads", () => {
    const lineup = lineupOf([shelved("belowCap"), plain]);
    const read = loaded(decodeLineup(encodeLineup(lineup)));
    expect(read.lineup).toEqual(lineup);
    expect(read.fileVersion).toBe(3);
  });

  test("aVersionAboveTheNewestIsNewer", () => {
    const six = tree(lineupOf([shelved("noNumber")]));
    expect(decode({ ...six, version: VERSION + 1 })).toEqual({
      kind: "newerVersion",
      version: VERSION + 1,
    });
  });
});

/* ------------------------------------------------------------------------------------------------------------- */
/* LineupCodecV7Test                                                                                              */
/* ------------------------------------------------------------------------------------------------------------- */

describe("version 7 (LineupCodecV7Test)", () => {
  const KEY = "plannedWithoutCollections";
  const unfinalised: Lineup = createLineup({
    serverId: SERVER,
    userId: USER,
    catalogVersion: 1,
    utcOffsetMinutes: 0,
    finalised: false,
    channels: [],
  });
  const gaveUp = refreshMeta({
    plannedGeneration: 3n,
    plannedWithoutCollections: true,
  });

  // `b` with its version and its meta's flag replaced (undefined: the key removed).
  const rewritten = (
    b: Uint8Array,
    version: number,
    flag: unknown,
  ): Uint8Array => {
    const root = treeOf(b);
    const rest = omit(root.meta, KEY);
    const meta = flag === undefined ? rest : { ...rest, [KEY]: flag };
    return bytes({ ...root, version, meta });
  };

  test("aLineupThatGaveUpRoundTripsAtVersion7", () => {
    const b = encodeLineup(unfinalised, gaveUp);

    expect(versionOf(b)).toBe(7);
    expect(treeOf(b).meta[KEY]).toBe(true);
    const read = loaded(decodeLineup(b));
    expect(read.fileVersion).toBe(7);
    expect(read.meta).toEqual(gaveUp);
  });

  test("aLineupThatNeverGaveUpIsWrittenAsBefore", () => {
    const b = encodeLineup(unfinalised, {
      ...gaveUp,
      plannedWithoutCollections: false,
    });
    expect(versionOf(b)).toBe(3);
    expect(treeOf(b).meta[KEY]).toBeUndefined();
  });

  test("anOldFileWithoutTheFieldReadsAsNotGivenUp", () => {
    const old = rewritten(encodeLineup(unfinalised, gaveUp), 6, undefined);
    const read = loaded(decodeLineup(old));
    expect(read.fileVersion).toBe(6);
    expect(read.meta).toEqual({ ...gaveUp, plannedWithoutCollections: false });
  });

  test("theFieldBelowVersion7OrNotTrueIsUnreadable", () => {
    const seven = encodeLineup(unfinalised, gaveUp);
    for (const version of [1, 2, 3, 4, 5, 6]) {
      for (const flag of [true, null]) {
        expect(decodeLineup(rewritten(seven, version, flag))).toEqual(
          unreadable,
        );
      }
    }
    for (const flag of [false, null, "true", 1]) {
      expect(decodeLineup(rewritten(seven, 7, flag))).toEqual(unreadable);
    }
  });

  test("version8IsTheNewestAndOnlyAGiveUpOrANoticeNeedsAHigherOne", () => {
    expect(VERSION).toBe(8);
    const other = lineupOf([
      starter("laughs", 110, "on", rules("Laughs", [genre("Comedy")])),
    ]);
    expect(versionOf(encodeLineup(other))).toBe(3);
  });

  test("theFlagIsNotWrittenOnceAPassIsTakenInOrTheLineupIsFinalised", () => {
    const passTaken = encodeLineup(unfinalised, {
      ...gaveUp,
      collectionPassActedOn: 1n,
    });
    const finalised = encodeLineup({ ...unfinalised, finalised: true }, gaveUp);
    for (const b of [passTaken, finalised]) {
      expect(versionOf(b)).toBe(3);
      expect(treeOf(b).meta[KEY]).toBeUndefined();
      expect(loaded(decodeLineup(b)).meta.plannedWithoutCollections).toBe(
        false,
      );
    }
  });

  test("aVersion7FileWithEveryLaterFeatureRoundTrips", () => {
    const crime = rules("Whodunit", [genre("Crime")]);
    const noNumber = starter(
      "laughs",
      110,
      "shelf",
      rules("Laughs", [genre("Comedy")]),
    );
    const added = copyLineupChannel(starter("whodunit", 210, "on", crime), {
      viewerChoice: "added",
    });
    const lineup: Lineup = {
      ...lineupOf([
        copyLineupChannel(noNumber, { shelfReason: "noNumber" }),
        added,
      ]),
      finalised: false,
    };

    const b = encodeLineup(lineup, gaveUp);

    expect(versionOf(b)).toBe(7);
    const read = loaded(decodeLineup(b));
    expect(read.fileVersion).toBe(7);
    expect(read.lineup).toEqual(lineup);
    expect(read.meta).toEqual(gaveUp);
  });
});

/* ------------------------------------------------------------------------------------------------------------- */
/* LineupCodecFormat4Test                                                                                         */
/* ------------------------------------------------------------------------------------------------------------- */

describe("format 4 (LineupCodecFormat4Test)", () => {
  // Rules that say 3, with a curated order and an unknown field, which the upgrade must keep.
  const v3 = (
    name: string,
    source: ChannelRules["sources"][number],
    o: {
      exclusions?: ChannelRules["exclusions"];
      filters?: ChannelRules["filters"];
    } = {},
  ): ChannelRules => ({
    ...rules(name, [source], { exclusions: o.exclusions ?? null }),
    formatVersion: 3,
    ordering: orderingOf("curated", null, { repeatGapMinutes: 90 }),
    filters: o.filters ?? null,
    extras: new Map([["futureField", "kept"]]),
  });

  const studioSource = v3("Studio", studio("Studio A"));
  const studioExclusion = v3("Not B", genre("Comedy"), {
    exclusions: [studio("Studio B")],
  });
  const studiosFilter = v3("Filtered", genre("Comedy"), {
    filters: filtersOf({ studios: ["Studio C"] }),
  });
  const noStudios = v3("Plain", genre("Drama"));
  const version2: ChannelRules = {
    ...rules("Two", [genre("Drama")]),
    formatVersion: 2,
    ordering: orderingOf("rotation"),
  };
  const version1 = rules("One", [genre("Drama")]);
  const alreadyFour: ChannelRules = {
    ...studioSource,
    formatVersion: 4,
    name: "Four",
  };

  const lineup = lineupOf([
    channel("custom-1", 600, "on", customSource(studioSource)),
    channel("custom-2", 601, "on", customSource(studioExclusion)),
    channel("custom-3", 602, "on", customSource(studiosFilter)),
    channel("custom-4", 603, "on", customSource(noStudios)),
    channel("custom-5", 604, "on", customSource(version2)),
    channel("custom-6", 605, "on", customSource(version1)),
    channel("custom-7", 606, "on", customSource(alreadyFour)),
    channel(
      "starter:studio",
      110,
      "on",
      starterSource({
        recipeKey: "studio",
        edited: false,
        rules: studioExclusion,
        previousRules: studioSource,
        rulesFromMs: 5n,
      }),
    ),
  ]);

  const read = (b: Uint8Array, gatePassed: boolean) =>
    loaded(decodeLineup(b, gatePassed));
  const rulesOf = (l: Lineup): ChannelRules[] =>
    l.channels.flatMap((c) => {
      const s = c.source;
      if (s.kind === "custom") return [s.rules];
      if (s.kind === "starter") {
        return s.previousRules === null
          ? [s.rules]
          : [s.rules, s.previousRules];
      }
      return [];
    });
  const four = (r: ChannelRules): ChannelRules => ({ ...r, formatVersion: 4 });

  test("withTheGateOffNothingIsUpgraded", () => {
    expect(read(encodeLineup(lineup), false).lineup).toEqual(lineup);
  });

  test("theAppDefaultIsPastTheGate", () => {
    const b = encodeLineup(lineup);
    expect(loaded(decodeLineup(b)).lineup).toEqual(read(b, true).lineup);
  });

  test("withTheGateOnStudioFilesThatSay3Say4AndNothingElseChanges", () => {
    const got = read(encodeLineup(lineup), true).lineup;
    expect(rulesOf(got)).toEqual([
      four(studioSource),
      four(studioExclusion),
      four(studiosFilter),
      noStudios,
      version2,
      version1,
      alreadyFour,
      four(studioExclusion),
      four(studioSource),
    ]);
    expect(got.channels.map((c) => c.id)).toEqual(
      lineup.channels.map((c) => c.id),
    );
  });

  test("theSameFileReadTwiceIsWrittenOnce", () => {
    const once = encodeLineup(read(encodeLineup(lineup), true).lineup);
    const twice = encodeLineup(read(once, true).lineup);
    expect(text(twice)).toBe(text(once));
  });

  test("aFileThatSays4IsReadAsItIsEitherWay", () => {
    for (const gate of [false, true]) {
      expect(rulesOf(read(encodeLineup(lineup), gate).lineup)[6]).toEqual(
        alreadyFour,
      );
    }
  });

  test("theDecodeCountsTheRulesItUpgraded", () => {
    const b = encodeLineup(lineup);
    const upgraded = read(b, true);
    // Three custom channels, and the starter's rules and previous rules.
    expect(upgraded.upgradedRules).toBe(5);
    expect(read(b, false).upgradedRules).toBe(0);
    expect(read(encodeLineup(upgraded.lineup), true).upgradedRules).toBe(0);
  });

  // A version 5 file (the spread day end) says 5 and is not a 3: the one-time rewrite and its invariant leave it alone.
  test("adr0026RewriteLeavesAV5StudioFileAlone", () => {
    const five: ChannelRules = {
      ...studioSource,
      formatVersion: 5,
      name: "Five",
    };
    const withFive = lineupOf([
      channel("custom-1", 600, "on", customSource(five)),
      channel("custom-2", 601, "on", customSource(studioSource)),
    ]);
    const decoded = read(encodeLineup(withFive), true);
    expect(rulesOf(decoded.lineup)).toEqual([five, four(studioSource)]);
    expect(decoded.upgradedRules).toBe(1);
  });
});

/* ------------------------------------------------------------------------------------------------------------- */
/* LineupCodecMovedTest                                                                                           */
/* ------------------------------------------------------------------------------------------------------------- */

describe("moved list (LineupCodecMovedTest)", () => {
  const laughs = channelId("starter:laughs");
  const base = lineupOf([
    starter("laughs", 110, "on", rules("Laughs", [genre("Comedy")])),
  ]);
  const noted = {
    ...base,
    movedNotices: [movedNotice(laughs, 50, 110, 20_000n)],
  };
  const readBytes = (b: Uint8Array) => loaded(decodeLineup(b));

  test("aNoticeRoundTripsAsVersionEightWithNoName", () => {
    const b = encodeLineup(noted);
    const read = readBytes(b);
    expect(read.lineup.movedNotices).toEqual(noted.movedNotices);
    expect(read.fileVersion).toBe(MOVED_VERSION);
    expect(JSON.stringify(treeOf(b).moved)).toBe(
      `[{"id":"starter:laughs","from":50,"to":110,"day":20000}]`,
    );
  });

  test("noNoticeLeavesTheFileAsItWas", () => {
    const b = encodeLineup(base);
    expect(readBytes(b).fileVersion).toBe(BASE_VERSION);
    expect("moved" in treeOf(b)).toBe(false);
  });

  test("aNoticeForAChannelThatIsGoneIsDropped", () => {
    const gone = {
      ...tree(noted),
      moved: [{ id: "custom:gone", from: 5, to: 600 }],
    };
    expect(loaded(decode(gone)).lineup.movedNotices).toEqual([]);
  });

  test("aMovedListInAnOlderFileIsUnreadable", () => {
    expect(decode({ ...tree(noted), version: MOVED_VERSION - 1 })).toEqual(
      unreadable,
    );
  });

  // What a refresh does to an old notice, then the file: no notice left, so the file is back at its old version.
  test("anExpiredNoticeLeavesTheFileAtItsOldVersion", () => {
    const old = movedNotice(laughs, 50, 110, 100n);
    const today = 100n + MovedNotice.KEEP_DAYS + 1n;
    const kept = MovedNotice.live([old], new Set(["starter:laughs"]), today);
    expect(kept).toEqual([]);
    expect(
      readBytes(encodeLineup({ ...base, movedNotices: kept })).fileVersion,
    ).toBe(BASE_VERSION);
    expect(
      MovedNotice.live([old], new Set(["starter:laughs"]), today - 1n),
    ).toHaveLength(1);
  });

  // `"moved": null` is the same as no key: readable, no notice, at a version below 8 and at 8 alike.
  test("aNullMovedIsReadableAtEveryVersionAndHoldsNoNotice", () => {
    for (const version of [BASE_VERSION, MOVED_VERSION - 1, MOVED_VERSION]) {
      const read = loaded(decode({ ...tree(base), moved: null, version }));
      expect(read.lineup.movedNotices).toEqual([]);
      expect(read.fileVersion).toBe(version);
    }
  });

  // A notice dated after today (a clock set ahead, a hand-edited file) is made today; it still ends KEEP_DAYS on.
  test("aNoticeFromTheFutureCountsAsMadeToday", () => {
    const today = 20_000n;
    const ids = new Set(["starter:laughs"]);
    for (const day of [
      today + 1n,
      today + 400n,
      4_000_000_000_000n,
      9223372036854775807n,
    ]) {
      const kept = MovedNotice.live(
        [movedNotice(laughs, 50, 110, day)],
        ids,
        today,
      );
      expect(kept).toEqual([movedNotice(laughs, 50, 110, today)]);
      expect(
        MovedNotice.live(kept, ids, today + MovedNotice.KEEP_DAYS + 1n),
      ).toEqual([]);
    }
    const past = MovedNotice.live(
      [movedNotice(laughs, 50, 110, -9223372036854775808n)],
      ids,
      today,
    );
    expect(past).toEqual([]);
  });

  const withMoved = (raw: string): Uint8Array =>
    bytes({ ...tree(base), moved: JSON.parse(raw), version: MOVED_VERSION });
  const good = `{"id":"starter:laughs","from":50,"to":110,"day":7}`;

  test("anAdviceEntryThatDoesNotReadIsDroppedAndNeverMakesTheFileUnreadable", () => {
    const bad = [
      `{"id":"starter:laughs","from":"50","to":110,"day":7}`,
      `{"id":"starter:laughs","to":110,"day":7}`,
      `{"id":"starter:laughs","from":50,"to":110}`,
      `{"id":"starter:laughs","from":5000,"to":110,"day":7}`,
      `{"id":"starter:laughs","from":50.5,"to":110,"day":7}`,
      `{"id":7,"from":50,"to":110,"day":7}`,
      `17`,
      `"garbage"`,
      `null`,
    ];
    for (const entry of bad) {
      expect(readBytes(withMoved(`[${entry}]`)).lineup.movedNotices).toEqual(
        [],
      );
      expect(
        readBytes(withMoved(`[${entry},${good}]`)).lineup.movedNotices,
      ).toHaveLength(1);
    }
    expect(readBytes(withMoved(`"not a list"`)).lineup.movedNotices).toEqual(
      [],
    );
    expect(readBytes(withMoved(`{"id":"x"}`)).lineup.movedNotices).toEqual([]);
  });

  test("anExtraKeyInAnEntryIsIgnored", () => {
    const extra = `{"id":"starter:laughs","from":50,"to":110,"day":7,"why":"floor"}`;
    expect(readBytes(withMoved(`[${extra}]`)).lineup.movedNotices).toEqual([
      movedNotice(laughs, 50, 110, 7n),
    ]);
  });

  // With no notice the encoder writes what it wrote before notices existed: no `moved` key, version 3.
  test("withNoNoticeTheBytesAreWhatTheEncoderAlwaysWrote", () => {
    const golden = String.raw`{"version":3,"serverId":"a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0","userId":"b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0","catalogVersion":1,"utcOffsetMinutes":0,"finalised":true,"channels":[{"id":"starter:laughs","defaultNumber":110,"numberOverride":null,"nameOverride":null,"state":"on","onSinceMs":1767225600000,"source":{"kind":"starter","recipeKey":"laughs","edited":false,"rules":"{\n  \"formatVersion\": 1,\n  \"name\": \"Laughs\",\n  \"seed\": \"18446744071683569202\",\n  \"sources\": [\n    {\n      \"type\": \"genre\",\n      \"name\": \"Comedy\"\n    }\n  ],\n  \"timing\": {\n    \"broadcastDay\": {\n      \"utcOffsetMinutes\": 0,\n      \"start\": \"06:00\"\n    }\n  }\n}\n"}}]}`;
    expect(text(encodeLineup(base))).toBe(golden);
  });
});
