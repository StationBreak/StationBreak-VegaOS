// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { channelId } from "../../../model/channelId";
import type { CanonicalId } from "../../../model/types";
import { AFTER_HOURS_KEY, withAdultMark } from "../../../rules/adultMark";
import type { ChannelRules } from "../../../rules/types";
import { NO_LIBRARY } from "../../../testing/catalogFixtures";
import { Library } from "../../../testing/curationFixtures";
import { Src, rules } from "../../../testing/snapshots";
import { leftoversPool } from "../leftovers";
import { evaluatePool } from "../../poolEvaluator";
import {
  POOL_CUSTOM,
  POOL_EXPLICIT_ONLY,
  POOL_GROWN_UP,
  POOL_KIDS_ONLY,
} from "../../poolPolicy";
import { basePolicyOf, policyOfChannel, policyOfRecipe } from "../kidStatus";
import {
  createLineup,
  createLineupChannel,
  customSource,
  LineupIds,
  starterSource,
  type LineupChannel,
} from "../lineup";
import {
  Curation,
  createCurationChannel,
  type CurationChannel,
} from "../curation/curation";
import type { Recipe } from "../recipe";
import { RecipeResolver } from "../recipeResolver";
import { StarterCatalog } from "../starterCatalog";
import { schedulerSettingsFromRules } from "../../schedulerSettingsFromRules";
import { SERVER, USER } from "../../../testing/catalogFixtures";
import { CollectionNames } from "../../../model/types";

// Ported from ExplicitPoolTest.kt, the parts that need the shipped starter catalog (deferred from the holds PR): After Hours is
// `explicitOnly` through `policyOfRecipe` and `basePolicyOf`, its pool holds every Explicit title, no other shipped recipe's pool
// does, and with After Hours off no Explicit title has a home. The library is the port's own invented titles.

const NAMES = new CollectionNames(new Map());
const recipe = (key: string): Recipe => {
  const found = StarterCatalog.recipe(key);
  if (found === null || found === undefined) throw new Error(key);
  return found;
};
const afterHours = recipe(AFTER_HOURS_KEY);

// Explicit titles (a rating, an Explicit tag, an Explicit genre, one of them anime), controls that are only Adult, a bare clip.
const lib = new Library();
const explicitFilm = lib.film({
  genres: ["Adult"],
  rating: "XXX",
  tags: ["porn"],
});
const explicitAnime = lib.film({
  genres: ["Anime", "Animation"],
  rating: "TV-MA",
  tags: ["hentai"],
});
const explicitShow = lib.show(3, {
  genres: ["Comedy"],
  rating: "TV-MA",
  tags: ["sexploitation"],
});
const adultAnime = lib.film({
  genres: ["Anime", "Animation"],
  rating: "TV-MA",
  tags: ["erotic"],
});
const adultFilm = lib.film({ genres: ["Drama"], rating: "R" });
const bare = lib.film({});
const snap = lib.snapshot();
const explicitTitles = new Set<CanonicalId>([
  explicitFilm,
  explicitAnime,
  explicitShow,
]);
const explicitIds = new Set(
  snap.items
    .filter((e) => explicitTitles.has(e.item.seriesId ?? e.item.id))
    .map((e) => e.item.id),
);

const rulesOf = (r: Recipe): ChannelRules =>
  RecipeResolver.resolve(r, SERVER, 0, NAMES, NO_LIBRARY);
const poolOf = (r: Recipe) =>
  new Set(
    evaluatePool(rulesOf(r), snap, policyOfRecipe(r)).items.map((i) => i.id),
  );

function curationOf(r: Recipe): CurationChannel {
  const rs = rulesOf(r);
  const pool = evaluatePool(rs, snap, policyOfRecipe(r)).items;
  return createCurationChannel({
    id: channelId(r.key),
    number: r.number,
    recipe: r,
    kid: false,
    rules: rs,
    settings: schedulerSettingsFromRules(rs),
    pool,
  });
}

function afterHoursAt(number: number | null, edited = false): LineupChannel {
  return createLineupChannel({
    id: LineupIds.starter(AFTER_HOURS_KEY),
    defaultNumber: number,
    numberOverride: null,
    nameOverride: null,
    state: "on",
    source: starterSource({
      recipeKey: AFTER_HOURS_KEY,
      edited,
      rules: rulesOf(afterHours),
    }),
    onSinceMs: 0n,
  });
}

describe("After Hours and the explicitOnly policy", () => {
  it("afterHoursIsExplicitOnlyAndItsPoolHoldsEveryExplicitTitleAndItsOwnSources", () => {
    expect(policyOfRecipe(afterHours)).toEqual(POOL_EXPLICIT_ONLY);
    const pool = poolOf(afterHours);
    for (const id of explicitIds)
      expect({ id, in: pool.has(id) }).toEqual({ id, in: true });
    // Its own sources still bring in grown-up titles: the TV-MA anime with the erotic tag is Adult and on it.
    const eroticId = snap.items.find(
      (e) => (e.item.seriesId ?? e.item.id) === adultAnime,
    )?.item.id as CanonicalId;
    expect(pool.has(eroticId)).toBe(true);
    expect(
      pool.has(
        snap.items.find((e) => e.item.id === bare)?.item.id as CanonicalId,
      ),
    ).toBe(false);
    // An R drama is Adult, not Explicit, and matches none of its sources.
    expect(pool.has(adultFilm)).toBe(false);
  });

  it("noExplicitTitleIsInAnyOtherShippedPool", () => {
    for (const r of StarterCatalog.recipes) {
      if (r.key === AFTER_HOURS_KEY) continue;
      const leaked = [...poolOf(r)].filter((id) => explicitIds.has(id));
      expect({ key: r.key, leaked }).toEqual({ key: r.key, leaked: [] });
    }
    for (const policy of [POOL_GROWN_UP, POOL_CUSTOM]) {
      for (const ceiling of [null, "PG", "TV-14"]) {
        const aired = leftoversPool(
          snap,
          new Set(),
          ceiling,
          policy,
        ).items.filter((i) => explicitIds.has(i.id));
        expect({ ceiling, policy: policy.kind, aired }).toEqual({
          ceiling,
          policy: policy.kind,
          aired: [],
        });
      }
    }
  });

  it("withAfterHoursOnEveryExplicitTitleHomesThereAnimeIncluded", () => {
    const keys = [
      AFTER_HOURS_KEY,
      "tokyo-after-school",
      "level-up",
      "shag-carpet",
      "neon-decade",
    ];
    const homes = Curation.homes(
      snap,
      keys.map((k) => curationOf(recipe(k))),
    );
    for (const title of explicitTitles) {
      expect({ title, home: homes.homeOf(title)?.value }).toEqual({
        title,
        home: AFTER_HOURS_KEY,
      });
    }
  });

  it("withAfterHoursOffNoExplicitTitleAirsAndALateSwitchOnAirsThem", () => {
    const keys = [
      "tokyo-after-school",
      "level-up",
      "shag-carpet",
      "neon-decade",
    ];
    const homes = Curation.homes(
      snap,
      keys.map((k) => curationOf(recipe(k))),
    );
    for (const title of explicitTitles) {
      expect({ title, home: homes.homeOf(title) }).toEqual({
        title,
        home: null,
      });
    }
    const late = Curation.lateOn(snap, curationOf(afterHours), homes);
    for (const title of explicitTitles) {
      expect({ title, homed: late.homed.has(title) }).toEqual({
        title,
        homed: true,
      });
    }
  });

  // A stored After Hours below 100 (no edit puts it there) is held as grown-up, not Explicit-only (fix round 1).
  it("afterHoursBelow100IsNotExplicitOnly", () => {
    expect(basePolicyOf(afterHoursAt(504))).toEqual(POOL_EXPLICIT_ONLY);
    expect(basePolicyOf(afterHoursAt(100))).toEqual(POOL_EXPLICIT_ONLY);
    expect(basePolicyOf(afterHoursAt(null))).toEqual(POOL_EXPLICIT_ONLY);
    expect(basePolicyOf(afterHoursAt(60))).toEqual(POOL_GROWN_UP);
    expect(basePolicyOf(afterHoursAt(99))).toEqual(POOL_GROWN_UP);
  });

  // The kid check comes first: a stored After Hours in the Kids band is a kid channel by number, so it is kids-only, never explicit.
  it("an After Hours starter numbered in the Kids band is kids-only", () => {
    for (const n of [1, 20, 33]) {
      expect({ n, got: basePolicyOf(afterHoursAt(n)) }).toEqual({
        n,
        got: POOL_KIDS_ONLY,
      });
    }
  });

  // Not in Fire's test: edited or not it is the same; a custom copy, marked or not, is custom, never explicitOnly; the kid
  // and other starters are unchanged; the lineup-aware policy gives the same answer.
  it("only the After Hours starter is explicitOnly: a custom copy, a kid channel and any other starter are not", () => {
    expect(basePolicyOf(afterHoursAt(504, true))).toEqual(POOL_EXPLICIT_ONLY);
    const copy = (id: string, r: ChannelRules, number: number) =>
      createLineupChannel({
        id: channelId(id),
        defaultNumber: null,
        numberOverride: number,
        nameOverride: null,
        state: "on",
        source: customSource(r),
        onSinceMs: 0n,
      });
    const marked = withAdultMark(rules([Src.genre("x")]), true);
    for (const c of [
      copy("custom:copy", marked, 504),
      copy("custom:plain", rules([Src.genre("x")]), 650),
      copy(`starter:${AFTER_HOURS_KEY}`, marked, 504),
    ]) {
      expect({ id: c.id.value, kind: basePolicyOf(c).kind }).toEqual({
        id: c.id.value,
        kind: "custom",
      });
    }
    expect(policyOfRecipe(recipe("level-up")).kind).not.toBe("explicitOnly");
    expect(
      basePolicyOf(copy("custom:kid", rules([Src.genre("x")]), 12)),
    ).toEqual(POOL_KIDS_ONLY);
    const lineup = createLineup({
      serverId: SERVER,
      userId: USER,
      catalogVersion: 1,
      utcOffsetMinutes: 0,
      finalised: true,
      channels: [afterHoursAt(504)],
    });
    expect(policyOfChannel(afterHoursAt(504), lineup)).toEqual(
      POOL_EXPLICIT_ONLY,
    );
  });
});
