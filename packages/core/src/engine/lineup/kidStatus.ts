// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  POOL_CUSTOM,
  POOL_GROWN_UP,
  POOL_KIDS_ONLY,
  type PoolPolicy,
} from "../poolPolicy";
import { channelNumber, type Lineup, type LineupChannel } from "./lineup";
import { isOnAirOn, type LineupDay } from "./lineupDay";
import { inRange } from "./lineupDefaults";
import { BAND_NUMBERS, type Recipe } from "./recipe";
import { StarterCatalog } from "./starterCatalog";

// Which recipes and channels are kid ones, and so held to made-for-kids content (spec 18, ADR-0019). Here, in the
// engine, so the planner ranks a recipe under the same hold the schedule applies to it. The Kotlin `KidStatus` object
// is a set of functions here. Its `policyOf` overloads are `policyOfRecipe` (a recipe) and `policyOfChannel` (a channel
// in a lineup, with or without a day).

/** A kid recipe is kids-only; any other (starter) recipe is grown-up (ADR-0020). */
export function policyOfRecipe(recipe: Recipe): PoolPolicy {
  return isKidRecipe(recipe) ? POOL_KIDS_ONLY : POOL_GROWN_UP;
}

/**
 * The policy of `channel` on its own (ADR-0019, ADR-0020): a kid channel (the kids leftovers included) is
 * kids-only; any other starter, edited or not, and the grown-up leftovers channel are grown-up; a custom channel
 * is `custom` (open, with `Approved` unrated under a ceiling; ADR-0028). It ignores the grown-up leftovers fallback, so it is wrong for a leftovers channel: every pool and
 * every inputs key must use `policyOfChannel` with the lineup. Safe on its own only for a starter or custom channel.
 */
export function basePolicyOf(channel: LineupChannel): PoolPolicy {
  if (isKidChannel(channel)) return POOL_KIDS_ONLY;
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
 * Whether `lineup` has a kid leftovers channel (Kids' Odds & Ends) switched on, whenever it starts; with `day`, whether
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

/** A kid channel: numbered in the Kids band, or a key that was ever kid-safe (whatever its number or edit). */
export function isKidChannel(channel: LineupChannel): boolean {
  const number = channelNumber(channel);
  // By number (the Kids band, 1 to 33) or by key. Before catalog 8 the Kids band was 1 to 99, so a custom channel or a stored
  // lineup numbered 34 to 99 was a kid channel by number. The port stores no lineup and creates no custom channel, so none
  // exists; before either does, CatalogRenumbering must move them (issue #222, guarded by app/src/noCustomChannels.test.ts).
  const inKidsBand = number !== null && inRange(BAND_NUMBERS.kids, number);
  const source = channel.source;
  const key =
    source.kind === "starter" || source.kind === "leftovers"
      ? source.recipeKey
      : customKidKeyOf(channel);
  return inKidsBand || (key !== null && isKidKey(key));
}

// A deliberate divergence from the reference, narrowing only (#224, deletable with #222): its isKidChannel reads the key only
// from a starter or leftovers source. A retired kid recipe (catalog 9) migrates to a keyless custom channel that keeps its ID
// (`starter:<key>`), which would then be a kid channel only by number. A custom channel is read by that ID instead: a
// parsed `starter:` or `leftovers:` prefix and the rest taken whole as the key, which isKidKey then matches exactly. Any
// other prefix, a missing or extra part, or a foreign ID gives null. A viewer's own custom channel is `custom:<n>`.
function customKidKeyOf(channel: LineupChannel): string | null {
  if (channel.source.kind !== "custom") return null;
  const id = channel.id.value;
  const colon = id.indexOf(":");
  if (colon < 0) return null;
  const kind = id.slice(0, colon);
  if (kind !== "starter" && kind !== "leftovers") return null;
  return id.slice(colon + 1);
}
