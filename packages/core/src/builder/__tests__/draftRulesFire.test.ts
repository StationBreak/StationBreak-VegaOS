// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
// Fire's `DraftRulesV7Test` and `DraftRulesRealDataTest`, and the source and unknown-field cases of #736.
import { RecipeResolver } from "../../engine/lineup/recipeResolver";
import { StarterCatalog } from "../../engine/lineup/starterCatalog";
import { CollectionNames } from "../../model/types";
import { readRulesText } from "../../rules/reader";
import { effectiveCaps, type ChannelRules } from "../../rules/types";
import { writeRules } from "../../rules/writer";
import { NO_LIBRARY, SERVER } from "../../testing/catalogFixtures";
import { ExampleFiles } from "../../testing/exampleFiles";
import { draftFromRules, type ChannelDraft } from "../channelDraft";
import { tierOfNumber } from "../familyTier";
import { draftProblem } from "../draftProblems";
import { draftToRules, type RulesTarget } from "../draftRules";

const OFFSET = 60;
const ID = "0123456789abcdef0123456789abcdef";

function read(value: object): ChannelRules {
  const result = readRulesText(
    JSON.stringify({
      seed: "7",
      sources: [{ type: "genre", name: "Comedy" }],
      timing: { broadcastDay: { utcOffsetMinutes: OFFSET, start: "06:00" } },
      ...value,
    }),
  );
  if (result.kind === "ok") return result.rules;
  throw new Error(result.kind);
}

const from = (rules: ChannelRules) => draftFromRules(rules, (s) => s.key);
const edit = (previous: ChannelRules): RulesTarget => ({
  kind: "edit",
  previous,
});
const copyOf = (carry: ChannelRules | null): RulesTarget => ({
  kind: "new",
  carry,
});
const written = (draft: ChannelDraft, target: RulesTarget) =>
  draftToRules(draft, OFFSET, target);

describe("rules formats 6 and 7", () => {
  const stored = (formatVersion: number, ordering: object = {}) =>
    read({ formatVersion, name: "Stored", ...ordering });
  const orders = [
    { ordering: { mode: "curated" } },
    {},
    { ordering: { mode: "chronological" } },
  ];

  it("an edit keeps 6 a 6 and 7 a 7", () => {
    for (const version of [6, 7]) {
      for (const ordering of orders) {
        const rules = stored(version, ordering);
        expect(writeRules(written(from(rules), edit(rules)))).toBe(
          writeRules(rules),
        );
        const renamed = { ...from(rules), name: "Renamed" };
        expect(written(renamed, edit(rules)).formatVersion).toBe(version);
      }
    }
  });

  it("an edit of a lower file stays below 7, and every copy of one is 7", () => {
    for (const version of [3, 4, 5, 6, 7]) {
      const rules = stored(version, { ordering: { mode: "curated" } });
      const draft = from(rules);
      if (version < 7) {
        const edited = written({ ...draft, name: "Renamed" }, edit(rules));
        expect(edited.formatVersion).toBeLessThanOrEqual(version);
      }
      const copy = written({ ...draft, name: "Copy" }, copyOf(rules));
      expect(copy.formatVersion).toBe(7);
    }
  });
});

describe("a draft of real rules saves back as they were", () => {
  // Caps the file leaves out have defaults, which the draft shows and writes out: the one reformatting.
  const asWritten = (rules: ChannelRules): ChannelRules => {
    const caps = effectiveCaps(rules);
    const ordering = rules.ordering;
    if (caps === null || ordering === null) return rules;
    const filled = from(rules);
    return {
      ...rules,
      ordering: {
        ...ordering,
        caps: {
          series: filled.seriesCap,
          film: filled.filmCap,
          extras: ordering.caps?.extras ?? caps.extras,
        },
      },
    };
  };
  const roundTrip = (rules: ChannelRules) => {
    const draft = from(rules);
    expect(draftProblem(draft)).toBeNull();
    return written(draft, edit(rules));
  };

  it("every starter recipe", () => {
    expect(StarterCatalog.recipes.length).toBeGreaterThan(20);
    for (const recipe of StarterCatalog.recipes) {
      const rules = RecipeResolver.resolve(
        recipe,
        SERVER,
        OFFSET,
        new CollectionNames(new Map()),
        NO_LIBRARY,
      );
      expect([recipe.key, writeRules(roundTrip(rules))]).toEqual([
        recipe.key,
        writeRules(asWritten(rules)),
      ]);
    }
  });

  it("every example file, but the ones with filler this app does not schedule", () => {
    const files = [...ExampleFiles.valid, ...ExampleFiles.validV2];
    const skipped: string[] = [];
    for (const [file, text] of files) {
      const result = readRulesText(text);
      if (result.kind !== "ok") {
        skipped.push(file);
        continue;
      }
      expect([file, writeRules(roundTrip(result.rules))]).toEqual([
        file,
        writeRules(asWritten(result.rules)),
      ]);
    }
    expect(files.length).toBeGreaterThan(20);
    expect(skipped).toEqual([
      "filler-between-every-n.json",
      "filler-pad-to-grid.json",
      "filler-tag-source.json",
      "full.json",
    ]);
  });
});

describe("draftFromRules (#736)", () => {
  it("reads series, item and library sources as show, pick and library", () => {
    const draft = from(
      read({
        formatVersion: 7,
        sources: [
          { type: "series", id: ID },
          { type: "item", id: ID },
          { type: "library", id: ID },
        ],
      }),
    );
    expect(draft.sources.map((s) => [s.kind, s.key])).toEqual([
      ["show", ID],
      ["pick", ID],
      ["library", ID],
    ]);
  });

  it("takes the tier from the channel's number", () => {
    const rules = read({ formatVersion: 7 });
    const tierAt = (number: number | null) =>
      draftFromRules(rules, (s) => s.key, number).tier;
    expect([1, 40, 500, null].map(tierAt)).toEqual(
      [1, 40, 500, null].map((n) => tierOfNumber(n)),
    );
    expect(tierAt(1)).toBe("tots");
  });

  it("keeps a field it does not know, wherever it is, as other settings", () => {
    const broadcastDay = { utcOffsetMinutes: OFFSET, start: "06:00" };
    for (const value of [
      { note: "x" },
      { filters: { genres: ["Comedy"], note: "x" } },
      { ordering: { mode: "shuffle", note: "x" } },
      { ordering: { mode: "shuffle", caps: { series: 3, note: "x" } } },
      { timing: { note: "x", broadcastDay } },
      { timing: { broadcastDay: { ...broadcastDay, note: "x" } } },
    ]) {
      const draft = from(read({ formatVersion: 7, ...value }));
      expect([value, draft.kept.map((k) => k.kind)]).toEqual([
        value,
        expect.arrayContaining(["otherSettings"]),
      ]);
    }
  });
});
