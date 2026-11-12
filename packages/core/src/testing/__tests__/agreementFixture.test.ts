// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  diffDays,
  diffFields,
  diffLineup,
  enumName,
  report,
  type FixtureChannel,
  type FixtureDay,
  type FixtureLineup,
} from "../agreementFixture";

// The agreement test's diff helpers: they must say where a difference is, or an empty diff proves nothing.

const channel = (over: Partial<FixtureChannel> = {}): FixtureChannel => ({
  id: "starter:alpha",
  number: 110,
  source: { kind: "starter", recipeKey: "alpha", edited: false },
  state: "On",
  shelfReason: null,
  onSinceMs: "1000",
  seed: "42",
  rules: '{\n  "a": 1,\n  "b": 2\n}\n',
  previousRules: null,
  ...over,
});

const lineup = (channels: FixtureChannel[]): FixtureLineup => ({
  serverId: "s",
  userId: "u",
  catalogVersion: 3,
  utcOffsetMinutes: 0,
  finalised: true,
  useMyCollections: true,
  channels,
});

const day = (blocks: FixtureDay["channels"][number]["blocks"]): FixtureDay => ({
  index: 0,
  atMs: "5",
  channels: [
    {
      id: "starter:alpha",
      number: 110,
      name: "Alpha",
      n: "1",
      epochStartMs: "0",
      epochEndMs: "100",
      ordering: "Curated",
      seed: "42",
      ceilingRank: null,
      hidden: null,
      blocks,
    },
  ],
});

describe("agreement fixture diff", () => {
  it("findsNothingInEqualValues", () => {
    expect(diffLineup(lineup([channel()]), lineup([channel()]))).toEqual([]);
    expect(report([])).toBe("");
  });

  it("namesTheChannelTheFieldAndBothValues", () => {
    const found = diffLineup(
      lineup([channel()]),
      lineup([channel({ seed: "43", state: "Shelf" })]),
    );
    expect(found).toEqual([
      {
        where: "channel 110 (starter:alpha)",
        field: "state",
        expected: '"On"',
        actual: '"Shelf"',
      },
      {
        where: "channel 110 (starter:alpha)",
        field: "seed",
        expected: '"42"',
        actual: '"43"',
      },
    ]);
  });

  it("walksIntoASourceAndReportsAFieldOnlyOneSideHas", () => {
    const found = diffFields(
      "x",
      { source: { kind: "starter", edited: false } },
      { source: { kind: "starter", edited: true, extra: 1 } },
    );
    expect(found.map((d) => d.field)).toEqual([
      "source.edited",
      "source.extra",
    ]);
  });

  it("showsOnlyTheFirstDifferingLineOfALongText", () => {
    const found = diffFields(
      "x",
      { rules: "a\nb\nc\n" },
      { rules: "a\nB\nc\n" },
    );
    expect(found).toEqual([
      {
        where: "x",
        field: "rules",
        expected: 'line 2 "b"',
        actual: 'line 2 "B"',
      },
    ]);
  });

  it("reportsAChannelCountAndAMissingChannel", () => {
    const found = diffLineup(
      lineup([channel(), channel({ id: "b", number: 2 })]),
      lineup([channel()]),
    );
    expect(found[0].field).toBe("channels.length");
  });

  it("reportsTheFirstDifferingBlockOfADay", () => {
    const a = day([
      { startMs: "0", endMs: "50", itemId: "i", mediaStartOffsetMs: "0" },
      { startMs: "50", endMs: "100", slate: true },
    ]);
    const b = day([
      { startMs: "0", endMs: "50", itemId: "j", mediaStartOffsetMs: "0" },
      { startMs: "50", endMs: "99", slate: true },
    ]);
    const found = diffDays([a], [b]);
    expect(found).toHaveLength(1);
    expect(found[0]).toEqual({
      where: "day 0, channel 110 (starter:alpha), block 0",
      field: "itemId",
      expected: '"i"',
      actual: '"j"',
    });
  });

  it("reportsABlockCountAndAChannelThatIsMissingOrNew", () => {
    const one = day([{ startMs: "0", endMs: "100", slate: true }]);
    const none: FixtureDay = { ...one, channels: [] };
    expect(diffDays([one], [none])[0]).toMatchObject({
      field: "channel",
      actual: "missing",
    });
    expect(diffDays([none], [one])[0]).toMatchObject({
      field: "channel",
      actual: "present",
    });
    expect(diffDays([one, one], [one])[0]).toMatchObject({
      where: "days",
      field: "length",
    });
  });

  it("limitsTheReport", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      where: `w${i}`,
      field: "f",
      expected: "1",
      actual: "2",
    }));
    const text = report(many, 3);
    expect(text.split("\n")).toHaveLength(5);
    expect(text).toContain("30 difference(s)");
    expect(text).toContain("... and 27 more");
  });

  it("namesAnEnumMemberAsTheReferenceDoes", () => {
    expect(enumName("tooThin")).toBe("TooThin");
    expect(enumName("on")).toBe("On");
  });
});
