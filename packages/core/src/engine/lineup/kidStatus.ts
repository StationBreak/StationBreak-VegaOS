// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { AFTER_HOURS_KEY } from "../../rules/adultMark";
import {
  POOL_CUSTOM,
  POOL_EXPLICIT_ONLY,
  POOL_GROWN_UP,
  POOL_KIDS_ONLY,
  type PoolPolicy,
} from "../poolPolicy";
import { channelNumber, type Lineup, type LineupChannel } from "./lineup";
import { isOnAirOn, type LineupDay } from "./lineupDay";
import { inRange } from "./lineupDefaults";
import { BAND_NUMBERS, type Recipe } from "./recipe";
import { StarterCatalog } from "./starterCatalog";

// THE KID MODEL (the one definition; #223). Five predicates answer "is this kid?", and each has one job:
//  - `Recipe.kidSafe`: a recipe in the Kids band (`BAND_NUMBERS.kids`). Derived, never set (`createRecipe`); its ceiling is PG or lower.
//  - `EVER_KID_SAFE_KEYS` (`starterCatalog.ts`): every key that was kid-safe in any released catalog, retired or moved to
//    Family (`KIDS_KEYS_NOW_FAMILY`) or not. It is the memory that keeps a stored copy held to PG whatever its number.
//  - `isKidKey` (here, private): ever kid-safe and not one of the keys that moved to Family. These are kid by key.
//  - `isKidRecipe`: `kidSafe` or `isKidKey`. What a recipe is held to (`policyOfRecipe`).
//  - `isKidChannel`: in the Kids band (`BAND_NUMBERS.kids`) by number, or kid by key (read from the id for a retired recipe's custom channel).
//    What a channel is held to (`basePolicyOf`, `policyOfChannel`).
// A sixth thing, `ChannelCeilings.of` (`channelCeilings.ts`), is not a kid predicate but the rating CEILING: it covers kid
// channels, the Family keys of `EVER_KID_SAFE_KEYS`, and a built-in channel numbered in the Family or Teen band (see "kid
// channel versus kid ceiling" in `channelDays.ts`).
// `kidModel.test.ts` pins how these relate, so a change to one that breaks the others fails there.
//
// Which recipes and channels are kid ones, and so held to made-for-kids content (spec 18, ADR-0019). Here, in the
// engine, so the planner ranks a recipe under the same hold the schedule applies to it. The Kotlin `KidStatus` object
// is a set of functions here. Its `policyOf` overloads are `policyOfRecipe` (a recipe) and `policyOfChannel` (a channel
// in a lineup, with or without a day).

/**
 * A kid recipe is kids-only; After Hours is `explicitOnly` (#1078); any other (starter) recipe is grown-up (ADR-0020).
 */
export function policyOfRecipe(recipe: Recipe): PoolPolicy {
  if (isKidRecipe(recipe)) return POOL_KIDS_ONLY;
  if (recipe.key === AFTER_HOURS_KEY) return POOL_EXPLICIT_ONLY;
  return POOL_GROWN_UP;
}

/** The lowest number After Hours may hold as `explicitOnly` (#1078): the young bands below it promise their audience by number. */
const AFTER_HOURS_FLOOR = BAND_NUMBERS.general.first;

/**
 * The policy of `channel` on its own (ADR-0019, ADR-0020): a kid channel (the kids leftovers included) is
 * kids-only; the After Hours starter, edited or not, is `explicitOnly` (#1078); any other starter, edited or not, and the
 * grown-up leftovers channel are grown-up; a custom channel (a copy of After Hours included) is `custom` (open, with `Approved` unrated under a ceiling; ADR-0028). It ignores the grown-up leftovers fallback, so it is wrong for a leftovers channel: every pool and
 * every inputs key must use `policyOfChannel` with the lineup. Safe on its own only for a starter or custom channel.
 */
export function basePolicyOf(channel: LineupChannel): PoolPolicy {
  if (isKidChannel(channel)) return POOL_KIDS_ONLY;
  // A stored After Hours below the floor (#1078: no edit puts it there) is held as grown-up.
  if (
    isAfterHoursStarter(channel) &&
    (channelNumber(channel) ?? Number.MAX_SAFE_INTEGER) >= AFTER_HOURS_FLOOR
  ) {
    return POOL_EXPLICIT_ONLY;
  }
  if (
    channel.source.kind === "starter" ||
    channel.source.kind === "leftovers"
  ) {
    return POOL_GROWN_UP;
  }
  return POOL_CUSTOM;
}

/**
 * The policy `channel`'s pool is evaluated under in `lineup`: `basePolicyOf` (the channel), except that the grown-up
 * leftovers is `custom` (no hold, `Approved` still unrated under a ceiling; ADR-0028), not grown-up, while no kid leftovers channel is switched on in `lineup` (ADR-0020). Nothing
 * then takes the made-for-kids items the kid starters do not match, so the grown-up leftovers keeps them (under its
 * own ceiling) and the holds leave nothing airing nowhere. Grown-up starters keep the hold either way.
 *
 * Without `day` it is not day-scoped: it counts a kid leftovers channel that starts later as on, for what spans every
 * day (the inputs key). With the `LineupDay` it is for the holds of `day` (D1, #623): a kid leftovers channel that
 * starts after `day` airs nothing and claims nothing on it (#620), and one that has left by `day` airs nothing, so
 * neither counts as on: the grown-up leftovers is `custom` for the day. From its boundary it counts again. For one day's
 * holds (a pool, a play key) pass the day.
 */
export function policyOfChannel(
  channel: LineupChannel,
  lineup: Lineup,
  day?: LineupDay,
): PoolPolicy {
  return policyGivenKidLeftovers(
    channel,
    day === undefined
      ? hasKidLeftoversOn(lineup)
      : hasKidLeftoversOn(lineup, day),
  );
}

function policyGivenKidLeftovers(
  channel: LineupChannel,
  kidLeftoversOn: boolean,
): PoolPolicy {
  const policy = basePolicyOf(channel);
  const grownUpLeftovers =
    policy.kind === "grownUp" && channel.source.kind === "leftovers";
  return grownUpLeftovers && !kidLeftoversOn ? POOL_CUSTOM : policy;
}

/**
 * Whether `lineup` has a kid leftovers channel (Tots' Odds & Ends, 33, key `kids-odds-and-ends`) switched on, whenever it starts; with `day`, whether
 * it has one on the air on `day` (`isOnAirOn`): one starting later is off.
 */
export function hasKidLeftoversOn(lineup: Lineup, day?: LineupDay): boolean {
  return lineup.channels.some(
    (channel) =>
      isKidLeftoversOn(channel) &&
      (day === undefined || isOnAirOn(channel, day)),
  );
}

function isKidLeftoversOn(channel: LineupChannel): boolean {
  return (
    channel.source.kind === "leftovers" &&
    channel.state === "on" &&
    isKidChannel(channel)
  );
}

/**
 * A kid recipe: kids-only (a recipe in the Kids band), or a key that was ever kid-safe and is not a Family recipe now (a
 * retired kid recipe has no recipe left, but its stored copy keeps the hold by key).
 */
export function isKidRecipe(recipe: Recipe): boolean {
  return recipe.kidSafe || isKidKey(recipe.key);
}

// Ever kid-safe, and not one of the keys that moved to the Family band at catalog 8.
function isKidKey(key: string): boolean {
  return (
    StarterCatalog.EVER_KID_SAFE_KEYS.has(key) &&
    !StarterCatalog.KIDS_KEYS_NOW_FAMILY.has(key)
  );
}

/**
 * A kid channel: numbered in the Kids band, or a key that was ever kid-safe (whatever its number or edit). A retired kid
 * recipe's channel is custom but keeps its `starter:<key>` or `leftovers:<key>` ID, so the key is read from the ID there
 * and the kids-only hold survives retirement (#1044). A viewer's own channel is `custom:<id>` and never matches.
 */
export function isKidChannel(channel: LineupChannel): boolean {
  const number = channelNumber(channel);
  // By number (the Kids band, 1 to 33) or by key. A custom channel left at 34 to 99 is NOT a kid channel here: see "kid
  // channel versus kid ceiling" in `channelDays.ts` (`catalogRenumbering.ts` moves most of them; the floors move or refuse the rest).
  // The app creates no custom channel and stores no lineup yet (guarded by app/src/noCustomChannels.test.ts).
  const inKidsBand = number !== null && inRange(BAND_NUMBERS.kids, number);
  const key = recipeKeyOf(channel);
  return inKidsBand || (key !== null && isKidKey(key));
}

/**
 * The recipe key of a built-in channel: from its source, or, for a retired recipe's channel (custom with a `starter:` or
 * `leftovers:` ID), from the ID. Null for a viewer's own channel and an unusable one (`LineupChannel.recipeKey`).
 */
export function recipeKeyOf(channel: LineupChannel): string | null {
  const source = channel.source;
  switch (source.kind) {
    case "starter":
    case "leftovers":
      return source.recipeKey;
    case "custom":
      return keyOfRetiredId(channel.id.value);
    default:
      return null;
  }
}

/** Whether `channel` is the After Hours starter, edited or not (not a custom copy). */
export function isAfterHoursStarter(channel: LineupChannel): boolean {
  const source = channel.source;
  return source.kind === "starter" && source.recipeKey === AFTER_HOURS_KEY;
}

// The key of an ID that is `starter:<key>` or `leftovers:<key>`, else null (`ChannelId.value.takeIf { ... }?.substringAfter(':')`).
function keyOfRetiredId(id: string): string | null {
  return id.startsWith("starter:") || id.startsWith("leftovers:")
    ? id.slice(id.indexOf(":") + 1)
    : null;
}
