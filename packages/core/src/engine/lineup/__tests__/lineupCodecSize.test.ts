// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { LineupLimits } from "../../../model/lineupLimits";
import { CollectionNames } from "../../../model/types";
import {
  NO_EXTRAS,
  type ChannelRules,
  type Source,
} from "../../../rules/types";
import { writeRules } from "../../../rules/writer";
import { testCatalog } from "../../../testing/catalogFixtures";
import {
  channel,
  genre,
  leftovers,
  lineupOf,
  rules,
  SERVER,
} from "../../../testing/lineupCodecFixtures";
import { idOf, snapshot } from "../../../testing/snapshots";
import { decodeLineup, encodeLineup } from "../lineupCodec";
import {
  copyLineupChannel,
  customSource,
  starterSource,
  starterWithPrevious,
  type ChannelState,
  type CurationBasis,
  type LineupChannel,
} from "../lineup";
import { LibraryNames } from "../libraryNames";
import { LineupDefaults } from "../lineupDefaults";
import { LineupPlanner } from "../lineupPlanner";
import { createLeftoversRecipe, createRecipe, type Recipe } from "../recipe";
import { RecipeResolver } from "../recipeResolver";
import { refreshMeta } from "../refreshMeta";
import { prefixMatcher, type Theme } from "../theme";

// Ported from the size tests of LineupCodecV3Test.kt at the reference pin: a lineup at the worst case the planner allows
// stays under the file cap, and every starter's rules stay at their budget. The three that plan with `LineupPlanner`
// check the files the planner gives.

const MAX_PAD = 200;
const fileBytes = (r: ChannelRules): number =>
  new TextEncoder().encode(JSON.stringify(writeRules(r))).length;

const worstCollections = new CollectionNames(
  new Map(
    Array.from({ length: 300 }, (_, i) => [
      idOf(0x1000 + i + 1),
      "Box Set  Collection",
    ]),
  ),
);
const worstLibrary = new LibraryNames(
  snapshot({ libraries: [] }),
  worstCollections,
);
const boxSets = {
  kind: "collection" as const,
  match: prefixMatcher("box set"),
};
const noThemeStudios: Theme["themeStudios"] = [];
const theme = (anchors: Theme["anchors"]): Theme => ({
  anchors,
  themeStudios: noThemeStudios,
  format: null,
  animeOnly: false,
});
const studioSource = (name: string): Source => ({
  kind: "studio",
  name,
  extras: NO_EXTRAS,
});
const longStudios = Array.from({ length: 60 }, (_, i) =>
  studioSource("é".repeat(200) + (i + 1)),
);
const comedy: Source[] = [genre("Comedy")];
const shapes: [Theme, Source[]][] = [
  [theme([boxSets]), comedy],
  [theme([]), [...comedy, ...longStudios]],
  [theme([boxSets]), [...comedy, ...longStudios.slice(0, 3)]],
];

function worstRecipe(n: number): Recipe {
  const [shape, sources] = shapes[n % shapes.length] as [Theme, Source[]];
  return createRecipe({
    key: `s${n}`,
    name: `Starter ${n}`,
    personality: "Synthetic.",
    band: "general",
    number: 110,
    optIn: false,
    sources,
    exclusions: [],
    maxRating: null,
    ordering: "curated",
    collectionHints: [],
    theme: shape,
  });
}

// The recipe is named first, so the resolver measures the name; padding then closes the gap to the budget.
const resolved = (n: number): ChannelRules =>
  paddedToBudget(
    RecipeResolver.resolve(
      worstRecipe(n),
      SERVER,
      0,
      worstCollections,
      worstLibrary,
    ),
  );

// `r` with tag sources added (the longest that still fits, one after another), then a longer name for the last few
// bytes: a copy that sits at the budget.
function paddedToBudget(r: ChannelRules): ChannelRules {
  const budget = RecipeResolver.STARTER_RULES_BUDGET_BYTES;
  const withTag = (from: ChannelRules, index: number, length: number) => ({
    ...from,
    sources: [
      ...from.sources,
      {
        kind: "tag",
        name: `p${index}` + "y".repeat(length),
        extras: NO_EXTRAS,
      } as Source,
    ],
  });
  let padded = r;
  let index = 0;
  while (fileBytes(withTag(padded, index, 0)) <= budget) {
    let length = 0;
    while (
      length < MAX_PAD &&
      fileBytes(withTag(padded, index, length + 1)) <= budget
    ) {
      length++;
    }
    padded = withTag(padded, index, length);
    index++;
  }
  return {
    ...padded,
    name: (padded.name ?? "") + "x".repeat(budget - fileBytes(padded)),
  };
}

const customChannels = (): LineupChannel[] =>
  [1, 2, 3, 4, 5].map((n) => {
    const many: Source[] = Array.from({ length: 256 }, (_, i) => ({
      kind: "collection",
      id: idOf(n * 1000 + i + 1),
      extras: NO_EXTRAS,
    }));
    return channel(
      `custom-${n}`,
      600 + n,
      "on",
      customSource(rules(`Mine ${n}`, many)),
    );
  });

const others = (): LineupChannel[] => [
  leftovers("kids-odds-and-ends", 99, "PG"),
  leftovers("odds-and-ends", 199, null),
  ...customChannels(),
];

const catalogOf = (recipes: readonly Recipe[], version = 1) =>
  testCatalog(recipes, {
    version,
    leftovers: [
      createLeftoversRecipe({
        key: "kids-odds-and-ends",
        name: "Kids' Odds",
        personality: "Kids' rest.",
        number: 99,
        maxRating: "PG",
      }),
      createLeftoversRecipe({
        key: "odds-and-ends",
        name: "Odds",
        personality: "The rest.",
        number: 199,
        maxRating: null,
      }),
    ],
  });

const libraries = (n: number) =>
  Array.from({ length: n }, (_, i) => `library-${i + 1}`);

test("aWorstCaseLineupStaysUnderTheCap", () => {
  const copies: ChannelRules[] = [];
  const starters = Array.from(
    { length: RecipeResolver.MAX_CATALOG_STARTERS },
    (_, i) => {
      const n = i + 1;
      const now = resolved(n);
      const on = n <= LineupDefaults.KEEPER_COPIES;
      copies.push(now);
      let source = starterSource({
        recipeKey: `s${n}`,
        edited: false,
        rules: now,
      });
      if (on) {
        copies.push(now);
        source = starterSource({
          recipeKey: `s${n}`,
          edited: false,
          rules: now,
          previousRules: now,
          rulesFromMs: 1_792_000_000_000n,
        });
      }
      return channel(`starter:s${n}`, 1000 + n, on ? "on" : "shelf", source);
    },
  );
  const basis: CurationBasis = {
    fromMs: 7_000n,
    on: new Set(starters.filter((c) => c.state === "on").map((c) => c.id)),
    household: true,
  };
  const lineup = {
    ...lineupOf([...starters, ...others()]),
    curationBasis: basis,
  };
  const meta = refreshMeta({
    plannedGeneration: 4n,
    collectionPassActedOn: 5n,
    plannedLibraries: libraries(10),
    extrasFromMs: 6n,
  });

  const copyBytes = copies.reduce((sum, r) => sum + fileBytes(r), 0);
  const encoded = encodeLineup(lineup, meta);

  expect(copies).toHaveLength(
    RecipeResolver.MAX_CATALOG_STARTERS + LineupDefaults.KEEPER_COPIES,
  );
  for (const r of copies) {
    const bytes = fileBytes(r);
    expect(bytes).toBeLessThanOrEqual(
      RecipeResolver.STARTER_RULES_BUDGET_BYTES,
    );
    expect(bytes).toBeGreaterThanOrEqual(
      RecipeResolver.STARTER_RULES_BUDGET_BYTES - 16,
    );
  }
  expect(copyBytes).toBeLessThanOrEqual(LineupLimits.MAX_FILE_BYTES / 2);
  expect(encoded.length).toBeLessThanOrEqual(LineupLimits.MAX_FILE_BYTES);
  // The biggest file there is reads back whole, inside the reader's own size limit.
  expect(decodeLineup(encoded).kind).toBe("loaded");
});

const unsynced = () => snapshot({ libraries: [], collectionsSynced: false });

// The viewer can switch every starter on, past the cap. Each starter at the budget, all on, each with previous rules at
// the budget too; a plan keeps previous rules on the first KEEPER_COPIES by number only, and the file stays under the cap.
test("everyStarterSwitchedOnStaysUnderTheCapAfterAPlan", () => {
  const boundary = 1_792_000_000_000n;
  const starters = Array.from(
    { length: RecipeResolver.MAX_CATALOG_STARTERS },
    (_, i) => {
      const n = i + 1;
      const now = resolved(n);
      const source = starterWithPrevious(
        starterSource({ recipeKey: `s${n}`, edited: false, rules: now }),
        now,
        boundary,
      );
      return copyLineupChannel(
        channel(`starter:s${n}`, 1000 + n, "on", source),
        {
          viewerChoice: "touched",
        },
      );
    },
  );
  const lineup = lineupOf([...starters, ...others()]);
  const catalog = catalogOf(
    Array.from({ length: RecipeResolver.MAX_CATALOG_STARTERS }, (_, i) =>
      worstRecipe(i + 1),
    ),
  );

  const planned = LineupPlanner.plan(
    lineup,
    lineup.serverId,
    lineup.userId,
    0,
    unsynced(),
    worstCollections,
    boundary - 3_600_000n,
    boundary,
    { catalog },
  );

  const withPrevious = planned.channels.filter(
    (c) => c.source.kind === "starter" && c.source.previousRules !== null,
  );
  const keepers = new Set(
    Array.from(
      { length: LineupDefaults.KEEPER_COPIES },
      (_, i) => `starter:s${i + 1}`,
    ),
  );
  expect(new Set(withPrevious.map((c) => c.id.value))).toEqual(keepers);
  const on = planned.channels.filter(
    (c) => c.id.value.startsWith("starter:") && c.state === "on",
  ).length;
  expect(on).toBe(RecipeResolver.MAX_CATALOG_STARTERS);
  const meta = refreshMeta({
    plannedGeneration: 4n,
    collectionPassActedOn: 5n,
    plannedLibraries: libraries(10),
    extrasFromMs: 6n,
    replanFromMs: boundary,
  });
  expect(encodeLineup(planned, meta).length).toBeLessThanOrEqual(
    LineupLimits.MAX_FILE_BYTES,
  );
});

// The withholding keepers (spec 23, D1): 95 starters at the budget, 60 of them hidden with rules of their own, and a newer
// catalog that changes every recipe, with and without the 15 recipes it adds. The plan keeps previous copies for the
// hidden starters up to the room, and the file stays within its bounds.
test("hiddenStartersKeepingTodaysRulesStayUnderTheCapAfterAPlan", () => {
  // 06:00 UTC, a day start of the starters' timing: the plan resolves them again with new rules from it.
  const boundary = 1_791_957_600_000n;
  const starters = Array.from({ length: 95 }, (_, i) => {
    const n = i + 1;
    const state: ChannelState =
      n <= 30 ? "on" : n <= 90 ? "userHidden" : "shelf";
    const source = starterSource({
      recipeKey: `s${n}`,
      edited: false,
      rules: resolved(n),
    });
    return copyLineupChannel(
      channel(`starter:s${n}`, 1000 + n, state, source),
      {
        viewerChoice: state !== "shelf" ? "touched" : "none",
      },
    );
  });
  const lineup = lineupOf([...starters, ...others()]);
  const synced = snapshot({ libraries: [], collectionsSynced: true });
  for (const recipes of [95, RecipeResolver.MAX_CATALOG_STARTERS]) {
    const newer = catalogOf(
      Array.from({ length: recipes }, (_, i) => {
        const r = worstRecipe(i + 1);
        return createRecipe({ ...r, sources: [...r.sources, genre("New")] });
      }),
      2,
    );

    const planned = LineupPlanner.plan(
      lineup,
      lineup.serverId,
      lineup.userId,
      0,
      synced,
      worstCollections,
      boundary - 3_600_000n,
      boundary,
      { catalog: newer },
    );

    const held = planned.channels.flatMap((c) =>
      c.source.kind === "starter" ? [c.source] : [],
    );
    const copies = [
      ...held.map((s) => s.rules),
      ...held.flatMap((s) =>
        s.previousRules === null ? [] : [s.previousRules],
      ),
    ];
    const hiddenKept = planned.channels.filter(
      (c) =>
        c.state === "userHidden" &&
        c.source.kind === "starter" &&
        c.source.previousRules !== null,
    ).length;
    expect(hiddenKept).toBeGreaterThanOrEqual(20);
    expect(copies.length).toBeLessThanOrEqual(
      RecipeResolver.MAX_CATALOG_STARTERS + LineupDefaults.KEEPER_COPIES,
    );
    for (const r of copies) {
      expect(fileBytes(r)).toBeLessThanOrEqual(
        RecipeResolver.STARTER_RULES_BUDGET_BYTES,
      );
    }
    const meta = refreshMeta({
      plannedGeneration: 4n,
      collectionPassActedOn: 5n,
      plannedLibraries: libraries(10),
      extrasFromMs: 6n,
    });
    expect(encodeLineup(planned, meta).length).toBeLessThanOrEqual(
      LineupLimits.MAX_FILE_BYTES,
    );
  }
});
