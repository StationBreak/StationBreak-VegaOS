// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { LineupLimits } from "../../model/lineupLimits";
import type { CanonicalId, CollectionNames } from "../../model/types";
import { autoSeed } from "../../primitives/seeds";
import {
  NO_EXTRAS,
  checkChannelRules,
  effectiveEpochHours,
  newRulesWriteVersion,
  type ChannelRules,
  type Source,
  type Timing,
} from "../../rules/types";
import { STUDIO_FOLD_2_GATE } from "../../rules/studioFold2Gate";
import { RULES_LIMITS, type OrderingMode } from "../../rules/vocabulary";
import { sourceEntry, SOURCE_SEPARATOR, writeRules } from "../../rules/writer";
import { foldAscii } from "../nameMatch";
import type { SchedulerSettings } from "../../model/schedule";
import { settingsOf } from "../schedulerSettingsFromRules";
import { LineupDefaults } from "./lineupDefaults";
import type { LibraryNames } from "./libraryNames";
import type { LeftoversRecipe, Recipe } from "./recipe";
import { foldMatcherName, type Theme } from "./theme";

// The newest version this app reads: the rules are built at it and then written at their write version.
const LATEST_FORMAT = RULES_LIMITS.SUPPORTED_FORMAT_VERSION;

// The two quotes around a JSON string.
const QUOTES = 2;

const MS_PER_HOUR = 3_600_000n;

/** The most sources a resolved starter keeps, whatever the budget allows. */
const MAX_STARTER_SOURCES = 48;

/**
 * Room for catalog starters in the lineup file, shelved ones included. The catalog holds the bound
 * (`starterCatalog.test.ts`); with `LineupDefaults.KEEPER_COPIES` it sizes the starter rules budget, which 110 keeps at
 * what 120 + the old cap of 50 gave.
 */
const MAX_CATALOG_STARTERS = 110;

/**
 * The most bytes one copy of a starter's rules takes in the lineup file (the rules text as a JSON string, escapes
 * included). The file holds the rules of every catalog starter, and the rules again as `previousRules` for its
 * keepers (the planner gives a previous copy only to them: the protected starters, then the switched-on starters
 * by number, together at most `LineupDefaults.KEEPER_COPIES` however many the viewer switches on, then the hidden and
 * opt-in starters whose pools the leftovers withhold, up to `MAX_CATALOG_STARTERS` + `LineupDefaults.KEEPER_COPIES` less the
 * starters in the lineup; any other starter takes new rules at once and holds no copy): at most
 * `MAX_CATALOG_STARTERS` + `LineupDefaults.KEEPER_COPIES` copies,
 * so all those copies together total at most half the file cap. The channel envelopes (IDs, numbers, state), the
 * leftovers, the custom channels, the curation basis and the meta sit in the other half; this bounds the copies
 * only, not each starter's whole entry.
 */
const STARTER_RULES_BUDGET_BYTES = Math.floor(
  Math.floor(LineupLimits.MAX_FILE_BYTES / 2) /
    (MAX_CATALOG_STARTERS + LineupDefaults.KEEPER_COPIES),
);

const encoder = new TextEncoder();

// The bytes `text` takes inside a JSON string, its quotes left out. Escaping goes character by character, so the
// escaped parts of a text add up to the escaped whole.
function escapedBytes(text: string): number {
  return encoder.encode(JSON.stringify(text)).length - QUOTES;
}

/**
 * What `rules` take in the lineup file: the rules text held as a JSON string, the size `STARTER_RULES_BUDGET_BYTES`
 * bounds.
 */
function fileBytes(rules: ChannelRules): number {
  return escapedBytes(writeRules(rules)) + QUOTES;
}

function seedOf(serverId: CanonicalId, key: string): bigint {
  const seed = autoSeed(serverId, "recipe", key);
  // The Kotlin `AutoSeed.derive` throws for a key that is not a recipe key.
  if (seed === null) throw new RangeError("The recipe key is not valid");
  return seed;
}

function timingAt(utcOffsetMinutes: number): Timing {
  return {
    blockLength: null,
    alignToGrid: false,
    epochHours: null,
    graceHours: null,
    gridMinutes: null,
    minRuntimeSeconds: null,
    broadcastDay: {
      utcOffsetMinutes,
      start: LineupDefaults.DAY_START,
      extras: NO_EXTRAS,
    },
    extras: NO_EXTRAS,
  };
}

function hinted(
  hints: readonly string[],
  collections: CollectionNames,
): Source[] {
  if (hints.length === 0) return [];
  const wanted = new Set(hints.map(foldAscii));
  const out: Source[] = [];
  for (const id of collections.ids) {
    const name = collections.get(id);
    if (name !== null && wanted.has(foldAscii(name))) {
      out.push({ kind: "collection", id, extras: NO_EXTRAS });
    }
  }
  return out;
}

function themed(recipe: Recipe, theme: Theme, names: LibraryNames): Source[] {
  // The Kotlin `LinkedHashSet<Source>` drops a source equal to one it holds, by value: the entry's text is that value.
  const seen = new Set<string>();
  const out: Source[] = [];
  const studios = new Set<string>();

  function add(source: Source): void {
    const key = sourceEntry(source);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(source);
    }
  }
  function addStudio(name: string): void {
    const folded = foldMatcherName(name);
    if (!studios.has(folded)) {
      studios.add(folded);
      add({ kind: "studio", name, extras: NO_EXTRAS });
    }
  }
  for (const source of recipe.sources) {
    if (source.kind === "studio") addStudio(source.name);
    else add(source);
  }
  for (const anchor of theme.anchors) {
    switch (anchor.kind) {
      case "collection":
        for (const id of names.collections(anchor.match)) {
          add({ kind: "collection", id, extras: NO_EXTRAS });
        }
        break;
      case "title":
        for (const source of names.titles(anchor.match)) add(source);
        break;
      case "studio":
        for (const studio of names.studios(anchor.match)) addStudio(studio);
        break;
    }
  }
  for (const matcher of theme.themeStudios) {
    for (const studio of names.studios(matcher)) addStudio(studio);
  }
  return out;
}

// The leading `candidates` that fit `MAX_STARTER_SOURCES` and `STARTER_RULES_BUDGET_BYTES`, always at least the first.
// The rules with the first source alone (`shell`) are measured once; each further source adds its own entry and the
// separator before it (`sourceEntry`), measured on its own as the file escapes it, so the sizes add up exactly and the
// rules are never written whole per source.
function withinBudget(
  shell: ChannelRules,
  candidates: readonly Source[],
): readonly Source[] {
  if (candidates.length <= 1) return candidates;
  let used = fileBytes(shell);
  let count = 1;
  while (count < candidates.length && count < MAX_STARTER_SOURCES) {
    const cost = escapedBytes(
      SOURCE_SEPARATOR + sourceEntry(candidates[count]),
    );
    if (used + cost > STARTER_RULES_BUDGET_BYTES) break;
    used += cost;
    count++;
  }
  return candidates.slice(0, count);
}

/**
 * The rules for `recipe` on `serverId`. The sources are the recipe's own, then a collection source for every
 * collection in `collections` whose name equals a hint (ASCII case-insensitive, as everywhere in the rules format),
 * in canonical-ID order and once each. A hint that matches nothing adds nothing. The broadcast day starts at
 * `LineupDefaults.DAY_START` at `utcOffsetMinutes`. `alignToGrid` is written as false, so the channel runs back to
 * back (the format's own default is true); every other timing field is left to its default.
 *
 * A themed recipe has its own sources, then for each anchor in turn: a collection source for every collection that
 * matches (the household's own included; the day build drops those when "Use my collections" is off), the series
 * and films that match a title anchor, or a studio source; then a studio source for each studio of `names` a theme
 * studio matches. Anchors come before theme studios so the cap never cuts an anchor first. A source already present
 * is dropped (studio sources by folded name), and the first ones that fit `MAX_STARTER_SOURCES` and
 * `STARTER_RULES_BUDGET_BYTES` are kept (so theme studios are cut first). Its ordering is curated. The format version
 * is the version of new rules (`newRulesWriteVersion`, ADR-0027, ADR-0034, ADR-0035): 7, the fair curated walk, the same as a new channel's.
 * `gatePassed` (the format 4 gate, kept for ADR-0026's tests) is passed through but cannot change it.
 */
function resolve(
  recipe: Recipe,
  serverId: CanonicalId,
  utcOffsetMinutes: number,
  collections: CollectionNames,
  names: LibraryNames,
  gatePassed: boolean = STUDIO_FOLD_2_GATE.WRITES_FORMAT_4,
): ChannelRules {
  const theme = recipe.theme;
  const candidates =
    theme === null
      ? [...recipe.sources, ...hinted(recipe.collectionHints, collections)]
      : themed(recipe, theme, names);
  const mode: OrderingMode | null =
    theme === null ? recipe.ordering : "curated";
  const rules: ChannelRules = {
    formatVersion: LATEST_FORMAT,
    name: recipe.name,
    seed: seedOf(serverId, recipe.key),
    sources: candidates.slice(0, 1),
    exclusions: recipe.exclusions.length === 0 ? null : recipe.exclusions,
    maxRating: recipe.maxRating,
    ordering:
      mode === null
        ? null
        : {
            mode,
            caps: null,
            repeatGapMinutes: null,
            pairUpToMinutes: null,
            extras: NO_EXTRAS,
          },
    timing: timingAt(utcOffsetMinutes),
    filler: null,
    filters: recipe.filters,
    extras: NO_EXTRAS,
  };
  checkChannelRules(rules);
  const fitted: ChannelRules = {
    ...rules,
    sources: withinBudget(rules, candidates),
  };
  checkChannelRules(fitted);
  const final: ChannelRules = {
    ...fitted,
    // The version of new rules (ADR-0027): 5, the spread day end, the same as a new channel's, so every resolved starter
    // is matched under studio fold 2 and spreads the end of its day. The format 4 gate is passed through but cannot
    // change it: the gate only matters for an edit.
    formatVersion: newRulesWriteVersion(fitted, null, gatePassed),
  };
  checkChannelRules(final);
  return final;
}

/**
 * The scheduler settings of a leftovers channel: those of a resolved recipe with the same key, no ordering of its
 * own (shuffle) and the same back-to-back timing. Its pool is the engine's business, not the rules'.
 */
function leftoversSettings(
  recipe: LeftoversRecipe,
  serverId: CanonicalId,
  utcOffsetMinutes: number,
): SchedulerSettings {
  return settingsOf(
    "shuffle",
    seedOf(serverId, recipe.key),
    timingAt(utcOffsetMinutes),
    null,
    null,
    // A leftovers channel shuffles: it has no curated tuning.
    null,
    // A leftovers channel has no rules file to say 5: it gathers the end of its day.
    "Gather",
  );
}

/**
 * How long one broadcast day of a resolved starter or a leftovers channel is, in milliseconds: the timing every one of
 * them resolves to (`LineupDefaults.DAY_START`, the format's epoch). The lineup's day (`LineupDay`).
 */
const DAY_MS: bigint = BigInt(effectiveEpochHours(timingAt(0))) * MS_PER_HOUR;

/** Turns a catalog recipe into the rules of a real channel. Pure: the same inputs give the same rules. */
export const RecipeResolver = {
  MAX_STARTER_SOURCES,
  MAX_CATALOG_STARTERS,
  STARTER_RULES_BUDGET_BYTES,
  DAY_MS,
  resolve,
  leftoversSettings,
  fileBytes,
} as const;
