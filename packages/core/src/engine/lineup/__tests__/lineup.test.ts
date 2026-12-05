// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { channelId } from "../../../model/channelId";
import { NO_EXTRAS, type ChannelRules } from "../../../rules/types";
import { idOf } from "../../../testing/snapshots";
import {
  channelNumber,
  copyLineupChannel,
  createLineup,
  createLineupChannel,
  customSource,
  leftoversSource,
  LineupIds,
  lineupOrNull,
  starterMapRules,
  starterSource,
  starterWithoutPrevious,
  starterWithPrevious,
  starterWithRulesNow,
  type ChannelState,
  type LineupChannel,
} from "../lineup";

// Ported from LineupTest.kt. The last tests are new: Lineup.kt has no Kotlin test of the Starter and LineupChannel
// checks, the Starter copies or LineupIds, so they are pinned here.

const SERVER = idOf(0x5e);
const USER = idOf(0x5f);

function channel(
  id: string,
  number: number | null,
  state: ChannelState = "on",
  override: number | null = null,
): LineupChannel {
  return createLineupChannel({
    id: channelId(id),
    defaultNumber: number,
    numberOverride: override,
    nameOverride: null,
    state,
    source: leftoversSource({ recipeKey: "odds", maxRating: null }),
    onSinceMs: 0n,
  });
}

function built(channels: readonly LineupChannel[]) {
  return createLineup({
    serverId: SERVER,
    userId: USER,
    catalogVersion: 1,
    utcOffsetMinutes: -300,
    finalised: true,
    channels,
  });
}

function checked(channels: readonly LineupChannel[]) {
  return lineupOrNull({
    serverId: SERVER,
    userId: USER,
    catalogVersion: 1,
    utcOffsetMinutes: -300,
    finalised: true,
    channels,
  });
}

function rulesOf(seed: bigint): ChannelRules {
  return {
    formatVersion: 1,
    name: null,
    seed,
    sources: [{ kind: "genre", name: "alpha", extras: NO_EXTRAS }],
    exclusions: null,
    maxRating: null,
    ordering: null,
    timing: {
      blockLength: null,
      alignToGrid: null,
      epochHours: null,
      graceHours: null,
      gridMinutes: null,
      minRuntimeSeconds: null,
      broadcastDay: { utcOffsetMinutes: 0, start: null, extras: NO_EXTRAS },
      extras: NO_EXTRAS,
    },
    filler: null,
    filters: null,
    extras: NO_EXTRAS,
  };
}

describe("Lineup", () => {
  it("ofOrNullGivesTheLineupWhenItHoldsTogether", () => {
    const channels = [
      channel("a", 1),
      channel("b", 2, "on", 7),
      channel("c", null, "shelf"),
      channel("d", null, "userHidden"),
    ];
    expect(checked(channels)).toEqual(built(channels));
    expect(checked(channels)).not.toBeNull();
    expect(checked([])).toEqual(built([]));
    expect(checked([])).not.toBeNull();
  });

  it("ofOrNullGivesNullWhereTheConstructorThrows", () => {
    const broken: [string, LineupChannel[], string][] = [
      [
        "duplicate IDs",
        [channel("a", 1), channel("a", 2)],
        "Channel IDs are unique",
      ],
      [
        "duplicate default numbers",
        [channel("a", 1), channel("b", 1, "shelf")],
        "Channel numbers are unique",
      ],
      [
        "an override on another number",
        [channel("a", 1), channel("b", 2, "on", 1)],
        "Channel numbers are unique",
      ],
      [
        "a switched-on channel without a number",
        [channel("a", null)],
        "A switched-on channel has a number",
      ],
    ];
    for (const [what, channels, message] of broken) {
      expect([what, checked(channels)]).toEqual([what, null]);
      expect(() => built(channels)).toThrow(new RangeError(message));
    }
  });

  it("aLeftoversCeilingIsOnTheLadder", () => {
    expect(
      leftoversSource({ recipeKey: "odds", maxRating: null }).maxRating,
    ).toBeNull();
    expect(
      leftoversSource({ recipeKey: "kids-odds", maxRating: "PG" }).maxRating,
    ).toBe("PG");
    const message = "The rating ceiling is not on the ladder";
    expect(() =>
      leftoversSource({ recipeKey: "kids-odds", maxRating: "PG-14" }),
    ).toThrow(new RangeError(message));
    expect(() =>
      leftoversSource({ recipeKey: "kids-odds", maxRating: "pg" }),
    ).toThrow(new RangeError(message));
  });

  it("aChannelShowsItsOverrideBeforeItsDefaultNumber", () => {
    expect(channelNumber(channel("a", 1))).toBe(1);
    expect(channelNumber(channel("a", 1, "on", 7))).toBe(7);
    expect(channelNumber(channel("a", null, "shelf"))).toBeNull();
  });

  // Fire's invariants since #1148: only a starter sits on the shelf for a reason; a starter or a custom channel (a retired starter
  // kept as custom) may leave, a leftovers channel may not.
  it("onlyAStarterHoldsAShelfReasonAndOnlyAStarterOrCustomLeaves", () => {
    const base = {
      id: channelId("a"),
      defaultNumber: 1,
      numberOverride: null,
      nameOverride: null,
      state: "on" as const,
      source: leftoversSource({ recipeKey: "odds", maxRating: null }),
      onSinceMs: 0n,
    };
    expect(() => createLineupChannel({ ...base, leavesAtMs: 5n })).toThrow(
      new RangeError("A leftovers channel cannot leave the lineup"),
    );
    expect(() =>
      createLineupChannel({ ...base, shelfReason: "belowCap" }),
    ).toThrow(new RangeError("Only a starter sits on the shelf for a reason"));
    const customChannel = {
      ...base,
      source: customSource(rulesOf(1n)),
    };
    expect(
      createLineupChannel({ ...customChannel, leavesAtMs: 5n }).leavesAtMs,
    ).toBe(5n);
    expect(() =>
      createLineupChannel({ ...customChannel, shelfReason: "empty" }),
    ).toThrow(new RangeError("Only a starter sits on the shelf for a reason"));
    const starter = starterSource({
      recipeKey: "alpha",
      edited: false,
      rules: rulesOf(1n),
    });
    const leaving = createLineupChannel({
      ...base,
      source: starter,
      leavesAtMs: 5n,
      shelfReason: "belowCap",
    });
    expect(leaving.leavesAtMs).toBe(5n);
    expect(leaving.chosenByViewer).toBe(false);
  });

  it("aStarterKeepsItsPreviousRulesAndTheirBoundaryTogether", () => {
    const message = "Previous rules go with their boundary";
    const now = rulesOf(1n);
    const before = rulesOf(2n);
    const base = { recipeKey: "alpha", edited: false, rules: now };
    expect(() => starterSource({ ...base, previousRules: before })).toThrow(
      new RangeError(message),
    );
    expect(() => starterSource({ ...base, rulesFromMs: 9n })).toThrow(
      new RangeError(message),
    );
    const starter = starterSource(base);
    expect(starter.previousRules).toBeNull();
    expect(starter.rulesFromMs).toBeNull();

    const pending = starterWithPrevious(starter, before, 9n);
    expect(pending).toEqual({
      ...starter,
      previousRules: before,
      rulesFromMs: 9n,
    });
    expect(starterWithoutPrevious(pending)).toEqual(starter);
    const replaced = starterWithRulesNow(pending, rulesOf(3n));
    expect(replaced).toEqual({ ...starter, rules: rulesOf(3n) });
    const mapped = starterMapRules(pending, (r) => ({
      ...r,
      seed: r.seed + 10n,
    }));
    expect(mapped.rules.seed).toBe(11n);
    expect(mapped.previousRules?.seed).toBe(12n);
    expect(starterMapRules(starter, (r) => r).previousRules).toBeNull();
  });

  it("lineupIdsAreStarterAndLeftoversKeys", () => {
    expect(LineupIds.starter("alpha")).toEqual(channelId("starter:alpha"));
    expect(LineupIds.leftovers("odds")).toEqual(channelId("leftovers:odds"));
  });

  // The `chosenByViewer` shorthand is the flag of `viewerChoice`: given beside it, the two must agree.
  it("chosenByViewerBesideAContradictingViewerChoiceIsRefused", () => {
    const input = {
      id: channelId("leftovers:odds"),
      defaultNumber: 1,
      numberOverride: null,
      nameOverride: null,
      state: "on" as const,
      source: leftoversSource({ recipeKey: "odds", maxRating: null }),
      onSinceMs: 0n,
    };
    expect(() =>
      createLineupChannel({
        ...input,
        viewerChoice: "none",
        chosenByViewer: true,
      }),
    ).toThrow(RangeError);
    expect(() =>
      createLineupChannel({
        ...input,
        viewerChoice: "touched",
        chosenByViewer: false,
      }),
    ).toThrow(RangeError);
    expect(() =>
      createLineupChannel({
        ...input,
        viewerChoice: "added",
        chosenByViewer: false,
      }),
    ).toThrow(RangeError);
    // Agreeing, or alone, they are fine.
    for (const given of [
      { viewerChoice: "none", chosenByViewer: false },
      { viewerChoice: "touched", chosenByViewer: true },
      { viewerChoice: "added", chosenByViewer: true },
      { chosenByViewer: true },
      { chosenByViewer: false },
      { viewerChoice: "added" },
    ] as const) {
      const made = createLineupChannel({ ...input, ...given });
      expect(made.chosenByViewer).toBe(made.viewerChoice !== "none");
    }
    expect(
      createLineupChannel({ ...input, chosenByViewer: true }).viewerChoice,
    ).toBe("touched");
  });

  // A copy with a `chosenByViewer` change is never ignored: it becomes the matching `viewerChoice`.
  it("aCopyWithAChosenByViewerChangeChangesTheViewerChoice", () => {
    const none = channel("leftovers:odds", 1);
    const touched = copyLineupChannel(none, { viewerChoice: "touched" });
    const added = copyLineupChannel(none, { viewerChoice: "added" });
    expect(touched.chosenByViewer).toBe(true);

    expect(
      copyLineupChannel(touched, { chosenByViewer: false }).viewerChoice,
    ).toBe("none");
    expect(
      copyLineupChannel(added, { chosenByViewer: false }).viewerChoice,
    ).toBe("none");
    expect(copyLineupChannel(none, { chosenByViewer: true }).viewerChoice).toBe(
      "touched",
    );
    // At least touched: a mark that is already higher stays.
    expect(
      copyLineupChannel(added, { chosenByViewer: true }).viewerChoice,
    ).toBe("added");
    // A change of the mark itself, and of anything else, keeps the flag in step.
    expect(
      copyLineupChannel(touched, { viewerChoice: "added" }).chosenByViewer,
    ).toBe(true);
    expect(
      copyLineupChannel(touched, { viewerChoice: "none" }).chosenByViewer,
    ).toBe(false);
    expect(copyLineupChannel(touched, { state: "shelf" }).viewerChoice).toBe(
      "touched",
    );
    // Both given and contradicting is refused here too.
    expect(() =>
      copyLineupChannel(touched, {
        viewerChoice: "none",
        chosenByViewer: true,
      }),
    ).toThrow(RangeError);
  });
});
