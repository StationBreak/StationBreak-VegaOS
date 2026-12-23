// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { channelId, type ChannelId } from "../../model/channelId";
import type { CanonicalId } from "../../model/types";
import type { ChannelRules } from "../../rules/types";
import type { MovedNoticeEntry } from "./movedNotice";
import { RATINGS } from "../../rules/vocabulary";

/** Where a lineup channel stands (the Kotlin `ChannelState`). */
export const CHANNEL_STATES = [
  /** Switched on: on the guide and in flipping. */
  "on",
  /** Known but not switched on: the planner may switch it on by itself, if it has a number and fills. */
  "shelf",
  /** Hidden or removed by the user: the planner never changes it. */
  "userHidden",
] as const;

export type ChannelState = (typeof CHANNEL_STATES)[number];

/**
 * What a lineup channel airs: a union on `kind` (the Kotlin sealed `ChannelSource`). Build one with `starterSource`,
 * `leftoversSource`, `customSource` or `unusableSource`, which hold the Kotlin `init` checks.
 */
export type ChannelSource =
  | ChannelSourceStarter
  | ChannelSourceLeftovers
  | ChannelSourceCustom
  | ChannelSourceUnusable;

/**
 * A catalog recipe resolved into `rules`. While not `edited` it follows catalog updates; once edited it is never
 * touched by them. A change of `rules` by the planner starts at a day boundary: `previousRules` are the rules before
 * it, kept for the days that start before `rulesFromMs` (both set, or both null). Use `starterWithPrevious`,
 * `starterWithoutPrevious` and `starterMapRules`, and `withNewRules` for a change, never a spread of one field.
 */
export interface ChannelSourceStarter {
  readonly kind: "starter";
  readonly recipeKey: string;
  readonly edited: boolean;
  readonly rules: ChannelRules;
  readonly previousRules: ChannelRules | null;
  readonly rulesFromMs: bigint | null;
}

/** The fields of a starter that are given; `previousRules` and `rulesFromMs` default to null. */
export type StarterInput = Omit<
  ChannelSourceStarter,
  "kind" | "previousRules" | "rulesFromMs"
> & {
  readonly previousRules?: ChannelRules | null;
  readonly rulesFromMs?: bigint | null;
};

/** The starter of `input`. Throws `RangeError` where the Kotlin `init` block's `require` fails. */
export function starterSource(input: StarterInput): ChannelSourceStarter {
  const previousRules = input.previousRules ?? null;
  const rulesFromMs = input.rulesFromMs ?? null;
  if ((previousRules === null) !== (rulesFromMs === null)) {
    throw new RangeError("Previous rules go with their boundary");
  }
  return {
    kind: "starter",
    recipeKey: input.recipeKey,
    edited: input.edited,
    rules: input.rules,
    previousRules,
    rulesFromMs,
  };
}

/** `starter` with `rules` kept for the days before `fromMs`: the pair is always set together. */
export function starterWithPrevious(
  starter: ChannelSourceStarter,
  rules: ChannelRules,
  fromMs: bigint,
): ChannelSourceStarter {
  return starterSource({
    ...starter,
    previousRules: rules,
    rulesFromMs: fromMs,
  });
}

/** `starter` with `rules` at once and no previous rules: for a starter nothing of which airs today. */
export function starterWithRulesNow(
  starter: ChannelSourceStarter,
  rules: ChannelRules,
): ChannelSourceStarter {
  return starterSource({
    ...starter,
    rules,
    previousRules: null,
    rulesFromMs: null,
  });
}

/** `starter` with no previous rules and no boundary. */
export function starterWithoutPrevious(
  starter: ChannelSourceStarter,
): ChannelSourceStarter {
  return starterSource({ ...starter, previousRules: null, rulesFromMs: null });
}

/** `starter` with `transform` applied to its rules and to its previous rules, so the two stay in step. */
export function starterMapRules(
  starter: ChannelSourceStarter,
  transform: (rules: ChannelRules) => ChannelRules,
): ChannelSourceStarter {
  return starterSource({
    ...starter,
    rules: transform(starter.rules),
    previousRules:
      starter.previousRules === null ? null : transform(starter.previousRules),
  });
}

/**
 * A leftovers channel: its pool is the engine's, worked out from the other channels, under `maxRating`. The ceiling is
 * a rating-ladder name or null. While `recipeKey` is in the catalog the planner takes the ceiling from the catalog on
 * every call; the stored one counts only once the key has left it.
 */
export interface ChannelSourceLeftovers {
  readonly kind: "leftovers";
  readonly recipeKey: string;
  readonly maxRating: string | null;
}

/** The leftovers source of `input`. Throws `RangeError` when the ceiling is not on the ladder. */
export function leftoversSource(input: {
  readonly recipeKey: string;
  readonly maxRating: string | null;
}): ChannelSourceLeftovers {
  if (input.maxRating !== null && !RATINGS.has(input.maxRating)) {
    throw new RangeError("The rating ceiling is not on the ladder");
  }
  return {
    kind: "leftovers",
    recipeKey: input.recipeKey,
    maxRating: input.maxRating,
  };
}

/** The user's own rules, or a starter whose recipe left the catalog. The planner never changes them. */
export interface ChannelSourceCustom {
  readonly kind: "custom";
  readonly rules: ChannelRules;
}

export function customSource(rules: ChannelRules): ChannelSourceCustom {
  return { kind: "custom", rules };
}

/** A stored channel that could not be read. Kept as written, so nothing is lost; only decoding makes one. */
export interface ChannelSourceUnusable {
  readonly kind: "unusable";
  readonly rawJson: string;
}

export function unusableSource(rawJson: string): ChannelSourceUnusable {
  return { kind: "unusable", rawJson };
}

/** Why an untouched starter is on the shelf (set by the planner). */
export const SHELF_REASONS = [
  /** Nothing in the libraries fits the channel. */
  "empty",
  /** Too little fits once every show has its best home. */
  "tooThin",
  /**
   * It fits but is not on: the planner's own picks (`LineupDefaults.PLANNER_PICKS`) are stronger, or it is one the viewer
   * chose and switched off.
   */
  "belowCap",
  /** It has no free channel number, so it has no room to air (whether anything fits is not checked). */
  "noNumber",
  /** It is opt-in: only on if the viewer switches it on. */
  "optIn",
] as const;

export type ShelfReason = (typeof SHELF_REASONS)[number];

/**
 * What the curation looked at on the days before `fromMs`: the channels `on` (the curated on-set) and the `household`
 * flag then in force.
 */
export interface CurationBasis {
  readonly fromMs: bigint;
  readonly on: ReadonlySet<ChannelId>;
  readonly household: boolean;
}

/**
 * One channel of a `Lineup`. Its `id` is permanent and separate from its number, so renumbering never breaks
 * favourites. `numberOverride` and `nameOverride` are the user's and do not detach a starter from the catalog.
 * `onSinceMs` is when the channel was last switched on (for a channel that was never on, when it joined the lineup); a
 * starter the planner switched on for the next boundary has that boundary, a time ahead, and is not on the air until
 * then (as `leavesAtMs` in reverse). `viewerChoice` is not "none" once the viewer switched the channel on or off or gave
 * it a number (`chosenByViewer` is that as a flag); it is "added" for an unedited starter the viewer switched on that the
 * planner had not picked, and the viewer's channels that add take no planner seat. The `onSinceMs` of a Shelf starter can
 * also mean "when the planner unpicked it" (a pick for the next boundary it took back: the time of the plan, never
 * ahead), as opposed to the time ahead of a viewer's switch-off of one waiting to start. `leavesAtMs` is when an
 * untouched starter the planner dropped goes to the shelf, and `shelfReason` why it is there (starters only). A retired starter kept as a custom channel also has a `leavesAtMs`, when the planner shelves one the viewer never touched (`LineupPlanner`'s retiredToCustom), but never a `shelfReason`; a leftovers channel never leaves. On a
 * `userHidden` starter that was on the air, `leavesAtMs` is an edit marker, not a departure: the boundary the viewer's
 * switch-off took effect at, which tells a switch-on before it to be an undo and which `rolled` clears and lowers an
 * "added" mark at. Build one with `createLineupChannel`, which holds the Kotlin `init` check.
 */
export interface LineupChannel {
  readonly id: ChannelId;
  readonly defaultNumber: number | null;
  readonly numberOverride: number | null;
  readonly nameOverride: string | null;
  readonly state: ChannelState;
  readonly source: ChannelSource;
  readonly onSinceMs: bigint;
  readonly viewerChoice: ViewerChoice;
  /** True once the viewer has touched the channel at all (`viewerChoice` is not "none"). */
  readonly chosenByViewer: boolean;
  readonly leavesAtMs: bigint | null;
  readonly shelfReason: ShelfReason | null;
}

/**
 * What the viewer has done to a channel, as far as the planner is concerned. A mark only goes up (none, touched, added)
 * through the viewer's edits; it drops on a reset, when the recipe leaves the catalog, and for a hidden channel once the
 * boundary it was hidden at has passed (`rolled`, which lowers "added" to "touched" there).
 *
 * The order of `VIEWER_CHOICES` is the rank: the edits raise a mark with `maxViewerChoice`, which compares by it (a test
 * pins it).
 * - "none": the viewer has not touched the channel.
 * - "touched": the viewer switched the channel on or off, renumbered it or swapped it. A starter that is on is a ranked
 *   pin: it uses a planner seat inside the top, none outside it.
 * - "added": the viewer switched an unedited starter on that the planner had not picked: it adds a channel. While it is
 *   on it takes part in the homing, is never ranked, uses no seat and always sits on top. Only a source that
 *   `canHoldAddedMark` holds it; only meaningful while the channel is on (off, it counts as a kept starter, or as
 *   hidden, with the mark kept).
 */
export const VIEWER_CHOICES = ["none", "touched", "added"] as const;
export type ViewerChoice = (typeof VIEWER_CHOICES)[number];

/** The higher of two marks. */
export function maxViewerChoice(
  a: ViewerChoice,
  b: ViewerChoice,
): ViewerChoice {
  return VIEWER_CHOICES.indexOf(a) >= VIEWER_CHOICES.indexOf(b) ? a : b;
}

/** The lower of two marks. */
export function minViewerChoice(
  a: ViewerChoice,
  b: ViewerChoice,
): ViewerChoice {
  return VIEWER_CHOICES.indexOf(a) <= VIEWER_CHOICES.indexOf(b) ? a : b;
}

/** Whether a channel with this source can carry the "added" mark: an unedited starter. */
export function canHoldAddedMark(source: ChannelSource): boolean {
  return source.kind === "starter" && !source.edited;
}

/**
 * The fields of a `LineupChannel` that are given; `viewerChoice` defaults to "none" (or to "touched" for the shorthand
 * `chosenByViewer: true`, which a caller that only knows the flag still passes), and the last two to null.
 */
export type LineupChannelInput = Omit<
  LineupChannel,
  "viewerChoice" | "chosenByViewer" | "leavesAtMs" | "shelfReason"
> & {
  readonly viewerChoice?: ViewerChoice;
  readonly chosenByViewer?: boolean;
  readonly leavesAtMs?: bigint | null;
  readonly shelfReason?: ShelfReason | null;
};

/**
 * The channel of `input`. Throws `RangeError` where the Kotlin `init` block's `require` fails, and when `chosenByViewer`
 * and `viewerChoice` are both given and disagree. A Kotlin `copy(...)` is `copyLineupChannel`: spreading a channel into
 * `createLineupChannel` carries its `chosenByViewer` along, which would contradict a changed `viewerChoice`.
 */
export function createLineupChannel(input: LineupChannelInput): LineupChannel {
  const leavesAtMs = input.leavesAtMs ?? null;
  const shelfReason = input.shelfReason ?? null;
  const viewerChoice: ViewerChoice =
    input.viewerChoice ?? (input.chosenByViewer === true ? "touched" : "none");
  // The shorthand is the flag of the mark: given beside it, the two must agree, never one silently winning.
  if (
    input.chosenByViewer !== undefined &&
    input.chosenByViewer !== (viewerChoice !== "none")
  ) {
    throw new RangeError("chosenByViewer contradicts viewerChoice");
  }
  if (!(input.source.kind === "starter" || shelfReason === null)) {
    throw new RangeError("Only a starter sits on the shelf for a reason");
  }
  if (!(input.source.kind !== "leftovers" || leavesAtMs === null)) {
    throw new RangeError("A leftovers channel cannot leave the lineup");
  }

  return {
    id: input.id,
    defaultNumber: input.defaultNumber,
    numberOverride: input.numberOverride,
    nameOverride: input.nameOverride,
    state: input.state,
    source: input.source,
    onSinceMs: input.onSinceMs,
    viewerChoice,
    chosenByViewer: viewerChoice !== "none",
    leavesAtMs,
    shelfReason,
  };
}

/**
 * The Kotlin `LineupChannel.copy`: `channel` with `changes`, checked again. A `chosenByViewer` change is never ignored:
 * `false` is `viewerChoice` "none", `true` is at least "touched" (a higher mark stays). A change of `viewerChoice` wins
 * over the flag the channel carries; both given and contradicting is refused.
 */
export function copyLineupChannel(
  channel: LineupChannel,
  changes: Partial<LineupChannelInput>,
): LineupChannel {
  const { chosenByViewer: flag, ...rest } = changes;
  const given = changes.viewerChoice;
  if (
    given !== undefined &&
    flag !== undefined &&
    flag !== (given !== "none")
  ) {
    throw new RangeError("chosenByViewer contradicts viewerChoice");
  }
  let viewerChoice = given ?? channel.viewerChoice;
  if (given === undefined && flag !== undefined) {
    viewerChoice = flag ? maxViewerChoice(viewerChoice, "touched") : "none";
  }
  return createLineupChannel({
    ...channel,
    ...rest,
    viewerChoice,
    chosenByViewer: viewerChoice !== "none",
  });
}

/** The number the channel is shown at, or null while it has none (it waits on the shelf for the user). */
export function channelNumber(channel: LineupChannel): number | null {
  return channel.numberOverride ?? channel.defaultNumber;
}

/**
 * One account's channel lineup on one server (spec 12). Every starter and leftovers channel uses the one
 * `utcOffsetMinutes` chosen at first setup.
 *
 * `useMyCollections` is the "Use my collections" flag. `curationBasis` keeps the old on-set and flag for days before
 * its boundary. `viewerChoicesKnown` is false for a lineup read from a file before version 3, whose
 * `LineupChannel.viewerChoice` is only inferred. `movedNotices` are the channels the band-floor migration moved (#1097) that the
 * viewer has not been told about yet.
 *
 * Invariants: channel IDs are unique, numbers that are set are unique, and every switched-on channel has a number.
 * Build one with `createLineup` or `lineupOrNull`.
 */
export interface Lineup {
  readonly serverId: CanonicalId;
  readonly userId: CanonicalId;
  readonly catalogVersion: number;
  readonly utcOffsetMinutes: number;
  readonly finalised: boolean;
  readonly channels: readonly LineupChannel[];
  readonly useMyCollections: boolean;
  readonly curationBasis: CurationBasis | null;
  readonly viewerChoicesKnown: boolean;
  readonly movedNotices: readonly MovedNoticeEntry[];
}

/** The fields of a `Lineup` that are given; the last four default to true, null, true and none. */
export type LineupInput = Omit<
  Lineup,
  "useMyCollections" | "curationBasis" | "viewerChoicesKnown" | "movedNotices"
> & {
  readonly useMyCollections?: boolean;
  readonly curationBasis?: CurationBasis | null;
  readonly viewerChoicesKnown?: boolean;
  readonly movedNotices?: readonly MovedNoticeEntry[];
};

function withDefaults(input: LineupInput): Lineup {
  return {
    serverId: input.serverId,
    userId: input.userId,
    catalogVersion: input.catalogVersion,
    utcOffsetMinutes: input.utcOffsetMinutes,
    finalised: input.finalised,
    channels: input.channels,
    useMyCollections: input.useMyCollections ?? true,
    curationBasis: input.curationBasis ?? null,
    viewerChoicesKnown: input.viewerChoicesKnown ?? true,
    movedNotices: input.movedNotices ?? [],
  };
}

/**
 * The lineup of `input`. Throws `RangeError` where the Kotlin `init` block's `require` fails, in the same order and
 * with the same messages.
 */
export function createLineup(input: LineupInput): Lineup {
  if (!uniqueIds(input.channels)) {
    throw new RangeError("Channel IDs are unique");
  }
  if (!uniqueNumbers(input.channels)) {
    throw new RangeError("Channel numbers are unique");
  }
  if (!onAreNumbered(input.channels)) {
    throw new RangeError("A switched-on channel has a number");
  }
  return withDefaults(input);
}

/**
 * The lineup, or null when `channels` break an invariant (duplicate IDs, duplicate numbers, or a switched-on channel
 * without a number), for callers such as decoding that must not throw.
 */
export function lineupOrNull(input: LineupInput): Lineup | null {
  const valid =
    uniqueIds(input.channels) &&
    uniqueNumbers(input.channels) &&
    onAreNumbered(input.channels);
  return valid ? withDefaults(input) : null;
}

// A channel ID is a value, so two IDs are equal when their texts are (a Kotlin data class), not when they are one
// object.
function uniqueIds(channels: readonly LineupChannel[]): boolean {
  return new Set(channels.map((c) => c.id.value)).size === channels.length;
}

function uniqueNumbers(channels: readonly LineupChannel[]): boolean {
  const numbers: number[] = [];
  for (const channel of channels) {
    const number = channelNumber(channel);
    if (number !== null) numbers.push(number);
  }
  return new Set(numbers).size === numbers.length;
}

function onAreNumbered(channels: readonly LineupChannel[]): boolean {
  const unnumbered = channels.some(
    (c) => c.state === "on" && channelNumber(c) === null,
  );
  return !unnumbered;
}

/** The permanent IDs of catalog channels. A starter keeps its ID when it becomes a custom channel. */
export const LineupIds = {
  /** `starter:<key>`. */
  starter: (recipeKey: string): ChannelId => channelId(`starter:${recipeKey}`),
  /** `leftovers:<key>`. */
  leftovers: (recipeKey: string): ChannelId =>
    channelId(`leftovers:${recipeKey}`),
  /** `custom:<unique>`: a channel the viewer made. */
  custom: (unique: string): ChannelId => channelId(`custom:${unique}`),
  /** Whether `id` is one the viewer made, whether or not this app can read the channel. */
  isCustom: (id: ChannelId): boolean => id.value.startsWith("custom:"),
} as const;

/**
 * A channel the viewer made: a custom source, a retired starter turned custom included (Fire `isTheViewers` in
 * `LineupService.kt`), a `custom:` channel, or one this app cannot read whose stored kind says custom.
 */
export function isViewerMade(channel: LineupChannel): boolean {
  const source = channel.source;
  return (
    source.kind === "custom" ||
    LineupIds.isCustom(channel.id) ||
    (source.kind === "unusable" && kindOf(source.rawJson) === "custom")
  );
}

/** The "kind" a stored channel's raw JSON names, or null when it names none. */
export function kindOf(rawJson: string): string | null {
  try {
    const value: unknown = JSON.parse(rawJson);
    const kind = (value as { kind?: unknown } | null)?.kind;
    return typeof kind === "string" ? kind : null;
  } catch {
    return null;
  }
}

/**
 * A readable custom channel with a `custom:` ID (Fire `isViewerCustom`): narrower than `isViewerMade`, so neither a
 * retired starter kept as custom nor an unreadable one counts.
 */
export function isViewerCustom(channel: LineupChannel): boolean {
  return channel.source.kind === "custom" && LineupIds.isCustom(channel.id);
}

/** How many channels the viewer made. */
export function viewerCustomCount(lineup: Lineup): number {
  return lineup.channels.filter((c) => LineupIds.isCustom(c.id)).length;
}
