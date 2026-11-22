// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  copyRecipe,
  recipeOf,
  testCatalog,
} from "@stationbreak/core/src/testing/catalogFixtures";
import {
  QUALIFYING_ITEMS,
  channelOf,
  libraryOf,
  nextDayStart,
  planOf,
} from "@stationbreak/core/src/testing/plannerFixtures";
import {
  LineupIds,
  type Lineup,
} from "@stationbreak/core/src/engine/lineup/lineup";
import {
  LineupEdits,
  switchOnEdit,
} from "@stationbreak/core/src/engine/lineup/lineupEdits";
import type { Recipe } from "@stationbreak/core/src/engine/lineup/recipe";
import {
  applyChoices,
  choicesAfter,
  decodeChoices,
  encodeChoices,
} from "./viewerChoices";

// Tripwires for the viewer-choice mark (#807, `ViewerChoice` none / touched / added in core). The mark is never stored: the
// store keeps the four fields of a choice, in version 1, and the mark is re-derived each run from the fresh plan, the stored
// choice, the time and the boundary (`applyChoices` through the edits). Changing the stored shape, or letting the mark leak
// into it, fails here. `CHOICE_FIELDS` and `ENCODED_VERSION` are not exported, so they are pinned by what they decide.

const FIELDS = ["id", "state", "numberOverride", "optInConfirmed"];

describe("the viewer-choices store does not hold the viewer-choice mark", () => {
  const sample = [
    {
      id: "starter:r50",
      state: "on",
      numberOverride: null,
      optInConfirmed: false,
    },
    {
      id: "starter:r51",
      state: "userHidden",
      numberOverride: 181,
      optInConfirmed: false,
    },
  ] as const;

  it("writes version 1 and exactly the four fields of a choice, in order (CHOICE_FIELDS, ENCODED_VERSION)", () => {
    const parsed = JSON.parse(encodeChoices(sample)) as {
      version: number;
      choices: Record<string, unknown>[];
    };
    expect(Object.keys(parsed)).toEqual(["version", "choices"]);
    expect(parsed.version).toBe(1);
    for (const choice of parsed.choices) {
      expect(Object.keys(choice)).toEqual(FIELDS);
    }
  });

  it("reads a choice with exactly those fields only: a fifth one makes the whole list unreadable", () => {
    const text = encodeChoices(sample);
    expect(decodeChoices(text)).toEqual(sample);
    for (const extra of [
      "viewerChoice",
      "added",
      "touched",
      "chosenByViewer",
    ]) {
      const parsed = JSON.parse(text) as { choices: Record<string, unknown>[] };
      (parsed.choices[0] as Record<string, unknown>)[extra] = "added";
      expect({ extra, read: decodeChoices(JSON.stringify(parsed)) }).toEqual({
        extra,
        read: [],
      });
    }
    // Another version is not read either.
    const other = { ...(JSON.parse(text) as object), version: 2 };
    expect(decodeChoices(JSON.stringify(other))).toEqual([]);
  });
});

describe("the viewer's switch-on through the stored choices", () => {
  const noon = 12n * 3_600_000n;
  const boundary = nextDayStart(noon);
  const theme = {
    anchors: [],
    themeStudios: [],
    format: null,
    animeOnly: false,
  };
  const keys = Array.from(
    { length: 56 },
    (_, i) => `r${String(i).padStart(2, "0")}`,
  );
  const recipes: Recipe[] = keys.map((k, i) =>
    copyRecipe(recipeOf(k, 110 + i), { ordering: "curated", theme }),
  );
  const catalog = testCatalog(recipes, { selectsByIdentity: true });
  const library = (raised: Record<string, number> = {}) =>
    libraryOf(
      new Map(keys.map((k) => [k, raised[k] ?? QUALIFYING_ITEMS] as const)),
    );
  const fresh = (raised: Record<string, number> = {}): Lineup =>
    planOf(null, library(raised), catalog, {
      nowMs: noon,
      boundaryMs: boundary,
    });

  // The viewer switches r50 (outside the planner's top 48) on, and the choices are stored.
  function storedSwitchOn() {
    const outcome = LineupEdits.apply(
      fresh(),
      switchOnEdit(LineupIds.starter("r50")),
      noon,
      boundary,
      catalog,
    );
    if (outcome.kind !== "applied") throw new Error("refused");
    expect(channelOf(outcome.lineup, "r50").viewerChoice).toBe("added");
    return {
      edited: outcome.lineup,
      stored: choicesAfter([], outcome.lineup, "starter:r50", false),
    };
  }

  it("never writes the mark, whatever it is (viewerChoice, added, touched)", () => {
    const { stored } = storedSwitchOn();
    const text = encodeChoices(stored);
    expect(text).not.toMatch(/viewerChoice|chosenByViewer|added|touched/i);
    expect(JSON.parse(text)).toEqual({
      version: 1,
      choices: [
        {
          id: "starter:r50",
          state: "on",
          numberOverride: null,
          optInConfirmed: false,
        },
      ],
    });
  });

  it("(a) a starter the planner shelves comes back Added on a fresh plan", () => {
    const { stored } = storedSwitchOn();
    const text = encodeChoices(stored);
    expect(channelOf(fresh(), "r50").state).toBe("shelf");

    const applied = applyChoices(fresh(), decodeChoices(text), noon, boundary);

    expect(channelOf(applied, "r50").state).toBe("on");
    expect(channelOf(applied, "r50").viewerChoice).toBe("added");
  });

  // Today this is what happens, and it diverges from the reference: when the planner now picks the starter itself, the
  // stored choice has nothing to switch on (the channel is already on), so the mark stays none and the next store drops
  // the entry. The reference keeps the viewer's mark. Tracked in issue #232.
  it("(b) a starter the planner now picks itself: the entry is dropped and the mark is none (diverges from the reference, #232)", () => {
    const { stored } = storedSwitchOn();
    // r50's fill rises, so on the fresh plan it is one of the planner's own 48 picks.
    const raised = { r50: QUALIFYING_ITEMS * 3 };
    expect(channelOf(fresh(raised), "r50").state).toBe("on");

    const applied = applyChoices(fresh(raised), stored, noon, boundary);

    expect(channelOf(applied, "r50").viewerChoice).toBe("none");
    expect(choicesAfter(stored, applied, null, false)).toEqual([]);
  });
});
