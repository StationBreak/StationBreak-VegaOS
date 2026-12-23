// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { ChannelId } from "../../model/channelId";
import { isAdultMarked, withAdultMark } from "../../rules/adultMark";
import { orderingMode, type ChannelRules } from "../../rules/types";
import { valueEquals } from "../valueEquals";
import { ChannelFloors } from "./channelFloors";
import { FreeNumbers, MAX_NUMBER } from "./freeNumbers";
import { isKidChannel } from "./kidStatus";
import {
  canHoldAddedMark,
  channelNumber,
  copyLineupChannel,
  createLineup,
  createLineupChannel,
  customSource,
  maxViewerChoice,
  type ChannelSourceCustom,
  type CurationBasis,
  type Lineup,
  type LineupChannel,
  type ViewerChoice,
  viewerCustomCount,
} from "./lineup";
import { lineupDayEndingAt, startsAfter } from "./lineupDay";
import { inRange, LineupDefaults, type IntRange } from "./lineupDefaults";
import { withBasisFor } from "./lineupRoll";
import { copyRules } from "./planning";
import {
  BAND_NUMBERS,
  bandOf,
  isYoungBand,
  type Band,
  type StarterCatalogView,
} from "./recipe";
import { StarterCatalog } from "./starterCatalog";

// Edits to a lineup (spec 21): pure, and the result always keeps the `Lineup` invariants. Nothing here checks the
// household cap; the user may switch on as many channels as they like. A port of LineupEdits.kt; a Kotlin `copy` goes
// through `createLineup`, `createLineupChannel` and `copyRules`, so it is checked again as the Kotlin `init` is.

/** "Use my collections" on or off (spec 23): a lineup-level edit, not a channel's. It starts at the next boundary. */
export interface UseMyCollectionsEdit {
  readonly kind: "useMyCollections";
  readonly on: boolean;
}

/**
 * The viewer has been told of the channels the band-floor migration moved (#1097): the pending `Lineup.movedNotices` are
 * cleared. A lineup-level edit, not a channel's; clearing none changes nothing.
 */
export interface AcknowledgeMovedEdit {
  readonly kind: "acknowledgeMoved";
}

/** `confirmedOptIn` must be true to switch on an opt-in (adult) starter or a copy of one. */
export interface SwitchOnEdit {
  readonly kind: "switchOn";
  readonly id: ChannelId;
  readonly confirmedOptIn: boolean;
}

/** Hides the channel. */
export interface SwitchOffEdit {
  readonly kind: "switchOff";
  readonly id: ChannelId;
}

/** Moves `id` to `number`; with `swapWith`, that channel, which must hold `number`, takes `id`'s old number. */
export interface SetNumberEdit {
  readonly kind: "setNumber";
  readonly id: ChannelId;
  readonly number: number;
  readonly swapWith: ChannelId | null;
}

/** Back to the default number; with `swapWith`, that channel, which must hold it, takes `id`'s current number. */
export interface ClearNumberEdit {
  readonly kind: "clearNumber";
  readonly id: ChannelId;
  readonly swapWith: ChannelId | null;
}

/**
 * Adds a custom channel, switched on. `number` null means "the first free one", worked out inside `LineupEdits.apply`: from
 * 600 for grown-up, else the first free number of the young band `band` (kids 1..33, family 34..66, teen 67..99; null is
 * grown-up). A given number decides alone whether the channel is a kid channel (the Kids band, 1..33); a `band` with a number
 * outside it is refused (`kidsBandOnly` for the Kids band, `outsideBand` for the others). A given number may be one the catalog
 * retired; only the automatic pick skips those. A number below the channel's floor (`ChannelFloors`) is refused as
 * `belowBand`. `customLimit` is the free tier's cap on the viewer's channels (null is none): a lineup that already holds
 * that many refuses the add as `customLimit`.
 */
export interface AddCustomEdit {
  readonly kind: "addCustom";
  readonly id: ChannelId;
  readonly rules: ChannelRules;
  readonly number: number | null;
  readonly band: Band | null;
  readonly customLimit: number | null;
}

/**
 * Replaces a custom channel's rules and number; with `swapWith`, that channel, which holds `number`, takes the old
 * number. The stored seed is kept, whatever seed `rules` has: a reshuffle is `ReseedEdit`, never a side effect. The
 * channel itself may move into the Kids band (1..33; it becomes a kid channel by number) or out of it; a swap that would send
 * another, grown-up channel into the band is refused. `number` null means the first free one in the young band `band`, else in
 * the custom band, worked out inside `LineupEdits.apply` like `AddCustomEdit`'s; a channel that already has a number in the
 * requested band (or, for none, outside the three young bands) keeps that number. A swap never changes the holder's kid status,
 * so one that would take a kid holder out of the band is refused. The new rules and number must keep the channel at or above its
 * floor (`ChannelFloors`): raising a ceiling past the band the channel's number is in is refused as `belowBand`, unless the edit
 * moves it up too.
 */
export interface ReplaceCustomEdit {
  readonly kind: "replaceCustom";
  readonly id: ChannelId;
  readonly rules: ChannelRules;
  readonly number: number | null;
  readonly swapWith: ChannelId | null;
  readonly band: Band | null;
}

/** Changes only the stored seed of a custom channel (Reshuffle). */
export interface ReseedEdit {
  readonly kind: "reseed";
  readonly id: ChannelId;
  readonly seed: bigint;
}

/**
 * Removes a custom channel. A custom channel this app cannot read (stored as an unusable source) is refused as
 * `notCustom`: data this app cannot read is not deleted by it.
 */
export interface RemoveCustomEdit {
  readonly kind: "removeCustom";
  readonly id: ChannelId;
}

/** An edit of one channel. */
export type ChannelEdit =
  | SwitchOnEdit
  | SwitchOffEdit
  | SetNumberEdit
  | ClearNumberEdit
  | AddCustomEdit
  | ReplaceCustomEdit
  | ReseedEdit
  | RemoveCustomEdit;

/** One change the user makes to a lineup's channels: on or off, a number, or a custom channel added or edited. */
export type LineupEdit =
  UseMyCollectionsEdit | AcknowledgeMovedEdit | ChannelEdit;

export function useMyCollectionsEdit(on: boolean): UseMyCollectionsEdit {
  return { kind: "useMyCollections", on };
}

export function acknowledgeMovedEdit(): AcknowledgeMovedEdit {
  return { kind: "acknowledgeMoved" };
}

// A custom channel's band is a young band, or none (Fire's `init` require).
function requireYoungOrNone(band: Band | null): void {
  if (band !== null && !isYoungBand(band)) {
    throw new RangeError("a custom channel's band is a young band, or none");
  }
}

export function switchOnEdit(
  id: ChannelId,
  confirmedOptIn = false,
): SwitchOnEdit {
  return { kind: "switchOn", id, confirmedOptIn };
}

export function switchOffEdit(id: ChannelId): SwitchOffEdit {
  return { kind: "switchOff", id };
}

export function setNumberEdit(
  id: ChannelId,
  number: number,
  swapWith: ChannelId | null = null,
): SetNumberEdit {
  return { kind: "setNumber", id, number, swapWith };
}

export function clearNumberEdit(
  id: ChannelId,
  swapWith: ChannelId | null = null,
): ClearNumberEdit {
  return { kind: "clearNumber", id, swapWith };
}

export function addCustomEdit(input: {
  readonly id: ChannelId;
  readonly rules: ChannelRules;
  readonly number: number | null;
  readonly band: Band | null;
  readonly customLimit?: number | null;
}): AddCustomEdit {
  requireYoungOrNone(input.band);
  return {
    kind: "addCustom",
    id: input.id,
    rules: input.rules,
    number: input.number,
    band: input.band,
    customLimit: input.customLimit ?? null,
  };
}

export function replaceCustomEdit(input: {
  readonly id: ChannelId;
  readonly rules: ChannelRules;
  readonly number: number | null;
  readonly swapWith?: ChannelId | null;
  readonly band: Band | null;
}): ReplaceCustomEdit {
  requireYoungOrNone(input.band);
  return {
    kind: "replaceCustom",
    id: input.id,
    rules: input.rules,
    number: input.number,
    swapWith: input.swapWith ?? null,
    band: input.band,
  };
}

export function reseedEdit(id: ChannelId, seed: bigint): ReseedEdit {
  return { kind: "reseed", id, seed };
}

export function removeCustomEdit(id: ChannelId): RemoveCustomEdit {
  return { kind: "removeCustom", id };
}

/** Why an edit was not applied. */
export type EditRefusal =
  /** No channel has the edit's ID. */
  | { readonly kind: "unknownChannel" }
  /** The channel could not be read, so it cannot be switched on. */
  | { readonly kind: "notSwitchable" }
  /** An opt-in starter, or a copy of an adult one, needs the user's confirmation to switch on. */
  | { readonly kind: "optInNotConfirmed" }
  /** The channel is the only one switched on. */
  | { readonly kind: "lastOn" }
  /** The channel has no number and none is free in its bands. */
  | { readonly kind: "noFreeNumber" }
  /** The number is outside `LineupEdits.MIN_NUMBER`..`LineupEdits.MAX_NUMBER`. */
  | { readonly kind: "outOfRange" }
  /**
   * The number is below `ChannelFloors.of` for the channel (#1097, as #1078 for After Hours): `needs` is the lowest band whose
   * numbers it may use, family, teen or general. A channel may move up a band, never down.
   */
  | { readonly kind: "belowBand"; readonly needs: Band }
  /** The edit is for a custom channel and this one is not. */
  | { readonly kind: "notCustom" }
  /** A reseed is for a channel that plays in a shuffle, and this one does not. */
  | { readonly kind: "notShuffle" }
  /** The viewer already has as many channels as `AddCustomEdit.customLimit` allows. */
  | { readonly kind: "customLimit" }
  /** A channel already has the ID of the channel to add. */
  | { readonly kind: "idTaken" }
  /** The Kids band (1 to 33) is for kid channels, and a kid channel stays in it. */
  | { readonly kind: "kidsBandOnly" }
  /** A custom channel asked for the young band `band` (family or teen) and a number outside it. */
  | { readonly kind: "outsideBand"; readonly band: Band }
  /** Another channel, `holder`, has the number (or the one named to swap is not it). */
  | { readonly kind: "numberTaken"; readonly holder: ChannelId };

export function numberTaken(holder: ChannelId): EditRefusal {
  return { kind: "numberTaken", holder };
}

/** What an edit did: the new lineup, or the reason it did nothing. */
export type EditOutcome =
  | { readonly kind: "applied"; readonly lineup: Lineup }
  | { readonly kind: "refused"; readonly refusal: EditRefusal };

const MIN_NUMBER = 1;

function refused(refusal: EditRefusal): EditOutcome {
  return { kind: "refused", refusal };
}

function appliedLineup(lineup: Lineup): EditOutcome {
  return { kind: "applied", lineup };
}

function sameId(a: ChannelId, b: ChannelId): boolean {
  return a.value === b.value;
}

const copyChannel = copyLineupChannel;

function copyLineup(lineup: Lineup, changes: Partial<Lineup>): Lineup {
  return createLineup({ ...lineup, ...changes });
}

function* numbersOf(range: IntRange): Generator<number> {
  for (let n = range.first; n <= range.last; n++) yield n;
}

/**
 * Applies `edit` to `lineup` at `nowMs`, numbering from `catalog`'s recipes and retired numbers. Bands and opt-in come
 * from `catalog`; whether a channel is a kid channel does not: `isKidChannel` reads the global
 * `StarterCatalog.EVER_KID_SAFE_KEYS`, whatever `catalog` is.
 *
 * An edit that changes the curated on-set (a starter switched on or off) is recorded in the lineup's basis, so the
 * days before `boundaryMs`, the next broadcast-day start, keep the old one (`withBasisFor`).
 */
function apply(
  lineup: Lineup,
  edit: LineupEdit,
  nowMs: bigint,
  boundaryMs: bigint,
  catalog: StarterCatalogView = StarterCatalog,
): EditOutcome {
  const outcome = applyLineupOrChannelEdit(
    lineup,
    edit,
    nowMs,
    boundaryMs,
    catalog,
  );
  if (outcome.kind !== "applied") return outcome;
  const keys = new Set(catalog.recipes.map((r) => r.key));
  return appliedLineup(
    withBasisFor(lineup, outcome.lineup, nowMs, boundaryMs, keys),
  );
}

function applyLineupOrChannelEdit(
  lineup: Lineup,
  edit: LineupEdit,
  nowMs: bigint,
  boundaryMs: bigint,
  catalog: StarterCatalogView,
): EditOutcome {
  switch (edit.kind) {
    case "useMyCollections":
      return appliedLineup(copyLineup(lineup, { useMyCollections: edit.on }));
    case "acknowledgeMoved":
      return appliedLineup(copyLineup(lineup, { movedNotices: [] }));
    default:
      return applyChannelEdit(lineup, edit, nowMs, boundaryMs, catalog);
  }
}

function applyChannelEdit(
  lineup: Lineup,
  edit: ChannelEdit,
  nowMs: bigint,
  boundaryMs: bigint,
  catalog: StarterCatalogView,
): EditOutcome {
  if (edit.kind === "addCustom") return addCustom(lineup, edit, nowMs, catalog);
  const channel = lineup.channels.find((c) => sameId(c.id, edit.id));
  if (channel === undefined) return refused({ kind: "unknownChannel" });
  const outcome = applyTo(lineup, channel, edit, nowMs, boundaryMs, catalog);
  return markChoice(lineup, edit, outcome, nowMs, boundaryMs, catalog);
}

// A viewer's switch or number marks the edited channel as chosen, and any channel the edit moved (a swap holder); a
// marked channel on the air stops leaving.
// A ReplaceCustom marks only the channel it swapped with: the edited one is the viewer's own anyway.
// A mark only goes up (none, touched, added): the edited channel gets the mark its own edit earns (`ownChoice`), a moved
// holder is touched, and neither lowers a mark the channel already has.
function markChoice(
  before: Lineup,
  edit: ChannelEdit,
  outcome: EditOutcome,
  nowMs: bigint,
  boundaryMs: bigint,
  catalog: StarterCatalogView,
): EditOutcome {
  const marksSelf = marksItself(edit);
  const viewerEdit =
    marksSelf || (edit.kind === "replaceCustom" && edit.swapWith !== null);
  // An edit that changed nothing is not a choice.
  if (
    !viewerEdit ||
    outcome.kind !== "applied" ||
    valueEquals(outcome.lineup, before)
  ) {
    return outcome;
  }
  const old = new Map(before.channels.map((c) => [c.id.value, c] as const));
  const marked = outcome.lineup.channels.map((it) => {
    const was = old.get(it.id.value);
    const moved =
      was !== undefined &&
      !sameId(it.id, edit.id) &&
      (channelNumber(was) !== channelNumber(it) || was.state !== it.state);
    if (marksSelf && sameId(it.id, edit.id) && was !== undefined) {
      return markedAs(it, ownChoice(edit, was, nowMs, boundaryMs, catalog));
    }
    return moved ? markedAs(it, "touched") : it;
  });
  return appliedLineup(copyLineup(outcome.lineup, { channels: marked }));
}

// `channel` with the mark raised to `earned` (never lowered); a channel on the air stops leaving: the viewer's choice
// beats the planner's.
function markedAs(channel: LineupChannel, earned: ViewerChoice): LineupChannel {
  const viewerChoice = maxViewerChoice(channel.viewerChoice, earned);
  return channel.state === "on"
    ? copyChannel(channel, {
        viewerChoice,
        leavesAtMs: null,
        shelfReason: null,
      })
    : copyChannel(channel, { viewerChoice });
}

// The mark the viewer's own edit earns the edited channel `was` (before the edit), to be raised to, never lowered to.
// Only an unedited starter can be added; anything else, an opt-in starter (the planner never picks one, so it is already
// unranked), a renumber and a swap are touched.
function ownChoice(
  edit: ChannelEdit,
  was: LineupChannel,
  nowMs: bigint,
  boundaryMs: bigint,
  catalog: StarterCatalogView,
): ViewerChoice {
  const adds = canHoldAddedMark(was.source) && !isOptIn(was, catalog);
  if (!adds) return "touched";
  // A leaving pick the viewer switches off is decided here: it holds "added" while hidden, so the switch-on of the same
  // day, an undo, restores "added" (undoing the switch-off of a leaving pick equals keeping it, which is an addition);
  // `rolled` lowers it to "touched" at the boundary.
  if (edit.kind === "switchOff") return leavingPick(was) ? "added" : "touched";
  if (edit.kind !== "switchOn") return "touched";
  if (isUndo(was, nowMs, boundaryMs)) return "touched";
  // A planner pick already chosen for the boundary and shown as starting: it was never outside the room.
  if (was.state === "on" && startsAfter(was, lineupDayEndingAt(boundaryMs))) {
    return "touched";
  }
  // A leaving pick kept, or a shelf, hidden, kept or numberless starter: a channel the planner had not picked, so it adds
  // one.
  return "added";
}

// An unedited starter on the air that the planner has set to leave at the boundary.
function leavingPick(channel: LineupChannel): boolean {
  return channel.state === "on" && channel.leavesAtMs !== null;
}

// A switch-on that takes back the viewer's own switch-off, before the boundary. Either the starter was on the air today
// and the switch-off recorded that (`hidden` leaves it hidden with `leavesAtMs` at the coming boundary, still ahead now;
// this does not depend on the curation basis, which only a curated starter has), or it is a shelf starter whose start is
// still ahead (a pick waiting for the boundary that the viewer switched off; the planner's own unpick stamps the plan's
// time, never one ahead) with a mark. It restores the channel with the mark it had, so an accidental off and on of a pick
// of the planner's does not grow the lineup. For a leaving pick the switch-off gave "added", so the undo equals keeping
// it: an addition. A planner unpick written by an older build, with its time still ahead, then renumbered (so marked),
// reads as an undo too, so as "touched", until the boundary.
function isUndo(
  was: LineupChannel,
  nowMs: bigint,
  boundaryMs: bigint,
): boolean {
  const offToday =
    was.state !== "on" && was.leavesAtMs !== null && was.leavesAtMs > nowMs;
  const waiting =
    was.state === "shelf" &&
    startsAfter(was, lineupDayEndingAt(boundaryMs)) &&
    was.viewerChoice !== "none";
  return offToday || waiting;
}

function marksItself(edit: ChannelEdit): boolean {
  return (
    edit.kind === "switchOn" ||
    edit.kind === "switchOff" ||
    edit.kind === "setNumber" ||
    edit.kind === "clearNumber"
  );
}

function applyTo(
  lineup: Lineup,
  channel: LineupChannel,
  edit: ChannelEdit,
  nowMs: bigint,
  boundaryMs: bigint,
  catalog: StarterCatalogView,
): EditOutcome {
  switch (edit.kind) {
    case "addCustom":
      return addCustom(lineup, edit, nowMs, catalog);
    case "replaceCustom":
      return replaceCustom(lineup, channel, edit, catalog);
    case "reseed":
      return reseed(lineup, channel, edit.seed);
    case "removeCustom":
      return removeCustom(lineup, channel);
    case "switchOn":
      return switchOn(
        lineup,
        channel,
        edit.confirmedOptIn,
        nowMs,
        boundaryMs,
        catalog,
      );
    case "switchOff":
      return switchOff(lineup, channel, boundaryMs);
    case "setNumber":
      return setNumber(lineup, channel, edit.number, edit.swapWith, catalog);
    case "clearNumber": {
      const def = channel.defaultNumber;
      if (def === null || channelNumber(channel) === def) {
        return appliedLineup(lineup);
      }
      return setNumber(lineup, channel, def, edit.swapWith, catalog);
    }
  }
}

/** The lowest number free for a new custom channel: the head of `freeCustomNumbers`. Null when there is none. */
function firstFreeCustom(
  lineup: Lineup,
  band: Band | null,
  catalog: StarterCatalogView = StarterCatalog,
): number | null {
  return freeCustomNumbers(lineup, band, catalog)[0] ?? null;
}

/**
 * Every number free for a new custom channel, lowest first: in the young band `band`, else (null) in
 * `LineupDefaults.CUSTOM_NUMBERS`. Free means no channel has it as a default or an override and `catalog` has not
 * retired it.
 */
function freeCustomNumbers(
  lineup: Lineup,
  band: Band | null,
  catalog: StarterCatalogView = StarterCatalog,
): number[] {
  const range =
    band === null ? LineupDefaults.CUSTOM_NUMBERS : BAND_NUMBERS[band];
  return [
    ...FreeNumbers.free(
      numbersOf(range),
      FreeNumbers.usedBy(lineup.channels),
      catalog,
    ),
  ];
}

function addCustom(
  lineup: Lineup,
  edit: AddCustomEdit,
  nowMs: bigint,
  catalog: StarterCatalogView,
): EditOutcome {
  // Checked again here, so an edit object built by hand cannot skip the factory's check.
  requireYoungOrNone(edit.band);
  const number = edit.number ?? firstFreeCustom(lineup, edit.band, catalog);
  if (lineup.channels.some((c) => sameId(c.id, edit.id))) {
    return refused({ kind: "idTaken" });
  }
  const limit = edit.customLimit;
  if (limit !== null && viewerCustomCount(lineup) >= limit) {
    return refused({ kind: "customLimit" });
  }
  if (number === null) return refused({ kind: "noFreeNumber" });
  const channel = createLineupChannel({
    id: edit.id,
    defaultNumber: null,
    numberOverride: number,
    nameOverride: null,
    state: "on",
    source: customSource(edit.rules),
    onSinceMs: nowMs,
  });
  const refusal = newNumberRefusal(lineup, channel, edit.band, catalog);
  if (refusal !== null) return refused(refusal);
  return appliedLineup(
    copyLineup(lineup, { channels: [...lineup.channels, channel] }),
  );
}

// Why the number of `channel`, new and custom, is not allowed: out of range, held, not a number of the requested young band, or
// below the channel's floor.
function newNumberRefusal(
  lineup: Lineup,
  channel: LineupChannel,
  band: Band | null,
  catalog: StarterCatalogView,
): EditRefusal | null {
  const number = channelNumber(channel) as number;
  const holder = lineup.channels.find((c) => channelNumber(c) === number);
  if (number < MIN_NUMBER || number > MAX_NUMBER) {
    return { kind: "outOfRange" };
  }
  if (holder !== undefined) return numberTaken(holder.id);
  if (band !== null && !inRange(BAND_NUMBERS[band], number)) {
    return outsideBand(band);
  }
  return belowFloor(channel, number, catalog);
}

// The Kids band keeps its own refusal (the Channels screen words it); Family and Teen name the band.
function outsideBand(band: Band): EditRefusal {
  return band === "kids"
    ? { kind: "kidsBandOnly" }
    : { kind: "outsideBand", band };
}

// The refusal when `number` is below the floor of `channel` (#1097), else null.
function belowFloor(
  channel: LineupChannel,
  number: number,
  catalog: StarterCatalogView,
): EditRefusal | null {
  const needs = ChannelFloors.needs(channel, catalog);
  return number < BAND_NUMBERS[needs].first
    ? { kind: "belowBand", needs }
    : null;
}

// The stored seed stays; the number moves by the rules of SetNumber, on a lineup that already has the new rules.
function replaceCustom(
  lineup: Lineup,
  channel: LineupChannel,
  edit: ReplaceCustomEdit,
  catalog: StarterCatalogView,
): EditOutcome {
  if (channel.source.kind !== "custom") return refused({ kind: "notCustom" });
  requireYoungOrNone(edit.band);
  const stored: ChannelSourceCustom = channel.source;
  // The stored seed stays, and so does the adult mark of a copy of After Hours (#984): a rewrite cannot unmark it. Stricter than
  // the reference, which carries over the seed only and so lets a rewrite drop the mark.
  const rules = withAdultMark(
    copyRules(edit.rules, { seed: stored.rules.seed }),
    isAdultMarked(stored.rules) || isAdultMarked(edit.rules),
  );
  const changed = copyChannel(keptByViewer(channel), {
    source: customSource(rules),
  });
  const number =
    edit.number ?? keptOrFirstFree(lineup, channel, edit.band, catalog);
  if (number === null) return refused({ kind: "noFreeNumber" });
  if (edit.band !== null && !inRange(BAND_NUMBERS[edit.band], number)) {
    return refused(outsideBand(edit.band));
  }
  return setNumber(
    replaced(lineup, changed),
    changed,
    number,
    edit.swapWith,
    catalog,
    true,
  );
}

// The channel's own number when it is already in the requested band (for none, outside the three young bands), else the first
// free one of that band.
function keptOrFirstFree(
  lineup: Lineup,
  channel: LineupChannel,
  band: Band | null,
  catalog: StarterCatalogView,
): number | null {
  const current = channelNumber(channel);
  const inBand =
    current !== null &&
    (band !== null
      ? inRange(BAND_NUMBERS[band], current)
      : !isYoungNumber(current));
  return inBand ? current : firstFreeCustom(lineup, band, catalog);
}

// Fire's `Band.of(current)?.young != true` negated.
function isYoungNumber(number: number): boolean {
  const band = bandOf(number);
  return band !== null && isYoungBand(band);
}

// A retired starter set to leave (`leavesAtMs`) that the viewer rewrites or reseeds is theirs now: it stays (#1148).
function keptByViewer(channel: LineupChannel): LineupChannel {
  return channel.leavesAtMs === null
    ? channel
    : copyChannel(channel, {
        leavesAtMs: null,
        viewerChoice: maxViewerChoice(channel.viewerChoice, "touched"),
      });
}

function reseed(
  lineup: Lineup,
  channel: LineupChannel,
  seed: bigint,
): EditOutcome {
  if (channel.source.kind !== "custom") return refused({ kind: "notCustom" });
  const stored: ChannelSourceCustom = channel.source;
  if (!shuffles(stored.rules)) return refused({ kind: "notShuffle" });
  return applied(
    lineup,
    copyChannel(keptByViewer(channel), {
      source: customSource(copyRules(stored.rules, { seed })),
    }),
  );
}

// Only a shuffle takes a new seed to a new order: rotation, in order and a copied built-in's own orders do not.
function shuffles(rules: ChannelRules): boolean {
  return orderingMode(rules) === "shuffle";
}

function removeCustom(lineup: Lineup, channel: LineupChannel): EditOutcome {
  if (channel.source.kind !== "custom") return refused({ kind: "notCustom" });
  if (isLastStaying(lineup, channel)) return refused({ kind: "lastOn" });
  return appliedLineup(without(lineup, channel.id));
}

// On the air and not set to leave at a boundary: a leaving channel does not keep the lineup from going empty (#1147).
function staysOn(channel: LineupChannel): boolean {
  return channel.state === "on" && channel.leavesAtMs === null;
}

// `channel` is the only channel that stays on: taking it off would leave none on after the boundary.
function isLastStaying(lineup: Lineup, channel: LineupChannel): boolean {
  return staysOn(channel) && lineup.channels.filter(staysOn).length === 1;
}

// The lineup without the channel `id`; the curation basis forgets it too.
function without(lineup: Lineup, id: ChannelId): Lineup {
  const basis = lineup.curationBasis;
  const curationBasis: CurationBasis | null =
    basis === null
      ? null
      : { ...basis, on: new Set([...basis.on].filter((x) => !sameId(x, id))) };
  return copyLineup(lineup, {
    channels: lineup.channels.filter((c) => !sameId(c.id, id)),
    curationBasis,
  });
}

function applied(lineup: Lineup, channel: LineupChannel): EditOutcome {
  return appliedLineup(replaced(lineup, channel));
}

function switchOn(
  lineup: Lineup,
  channel: LineupChannel,
  confirmedOptIn: boolean,
  nowMs: bigint,
  boundaryMs: bigint,
  catalog: StarterCatalogView,
): EditOutcome {
  // Already on but leaving: switching it on keeps it (the viewer's choice beats the planner's).
  if (
    channel.state === "on" &&
    !startsAfter(channel, lineupDayEndingAt(boundaryMs))
  ) {
    return applied(
      lineup,
      copyChannel(channel, { leavesAtMs: null, shelfReason: null }),
    );
  }
  if (channel.source.kind === "unusable") {
    return refused({ kind: "notSwitchable" });
  }
  // Checked before anything goes on the air now, a channel starting at the boundary included: the consent gate is never
  // passed by.
  if (!confirmedOptIn && isOptIn(channel, catalog)) {
    return refused({ kind: "optInNotConfirmed" });
  }
  // Switched on by the planner to start at the boundary: the viewer pressing On expects it on now, so it airs from now,
  // as any mid-day switch-on does (its pool less the basis's homes until the boundary).
  if (channel.state === "on") {
    return applied(
      lineup,
      copyChannel(channel, {
        onSinceMs: nowMs,
        leavesAtMs: null,
        shelfReason: null,
      }),
    );
  }
  return switchedOn(lineup, channel, nowMs, catalog);
}

// A channel without a number gets one first, as the user's (an override), so its default stays empty.
function switchedOn(
  lineup: Lineup,
  channel: LineupChannel,
  nowMs: bigint,
  catalog: StarterCatalogView,
): EditOutcome {
  const on = copyChannel(channel, {
    state: "on",
    onSinceMs: nowMs,
    leavesAtMs: null,
    shelfReason: null,
  });
  const kid = isKidChannel(channel);
  const number =
    channelNumber(channel) ??
    FreeNumbers.lowest(lineup.channels, channel, kid, catalog);
  if (number === null) return refused({ kind: "noFreeNumber" });
  if (channelNumber(channel) === null) {
    return applied(lineup, copyChannel(on, { numberOverride: number }));
  }
  return applied(lineup, on);
}

// Hidden by the viewer: it no longer sits on the shelf for a reason. A starter that was on the air is hidden from the
// boundary: it keeps a leave time at it, which is how a switch-on before then is told to be an undo, and which `rolled`
// clears when the boundary passes.
function hidden(
  lineup: Lineup,
  channel: LineupChannel,
  boundaryMs: bigint,
): EditOutcome {
  const wasOn = channel.state === "on" && channel.source.kind === "starter";
  return applied(
    lineup,
    copyChannel(channel, {
      state: "userHidden",
      leavesAtMs: wasOn ? boundaryMs : null,
      shelfReason: null,
    }),
  );
}

// Today is the day that ends at `boundaryMs` (`lineupDayEndingAt`).
function switchOff(
  lineup: Lineup,
  channel: LineupChannel,
  boundaryMs: bigint,
): EditOutcome {
  if (channel.state === "userHidden") return appliedLineup(lineup);
  // Switched on by the planner to start at the boundary: it never aired, so it goes back on the shelf. Checked before
  // the last-on rule: it is not on the air yet, so switching it off takes nothing off it.
  if (
    channel.state === "on" &&
    startsAfter(channel, lineupDayEndingAt(boundaryMs))
  ) {
    return applied(
      lineup,
      copyChannel(channel, {
        state: "shelf",
        leavesAtMs: null,
        shelfReason: null,
      }),
    );
  }
  if (isLastStaying(lineup, channel)) return refused({ kind: "lastOn" });
  return hidden(lineup, channel, boundaryMs);
}

function setNumber(
  lineup: Lineup,
  channel: LineupChannel,
  number: number,
  swapWith: ChannelId | null,
  catalog: StarterCatalogView,
  ownKidsMove = false,
): EditOutcome {
  const holder =
    lineup.channels.find(
      (c) => !sameId(c.id, channel.id) && channelNumber(c) === number,
    ) ?? null;
  const refusal = numberRefusal(
    channel,
    number,
    holder,
    swapWith,
    ownKidsMove,
    catalog,
  );
  if (refusal !== null) return refused(refusal);
  if (channelNumber(channel) === number) return appliedLineup(lineup);
  if (holder === null) return applied(lineup, withNumber(channel, number));
  return swapped(lineup, channel, holder, number, catalog);
}

// Why `channel` cannot take `number`, held by `holder` (or free). Kids off is the owner's explicit switch (ReplaceCustom,
// `ownKidsMove`), never a renumber, and only a kid channel moves into the Kids band. A channel never goes below its floor
// (#1097); the edit of its own kids status is judged at the number it moves to.
function numberRefusal(
  channel: LineupChannel,
  number: number,
  holder: LineupChannel | null,
  swapWith: ChannelId | null,
  ownKidsMove: boolean,
  catalog: StarterCatalogView,
): EditRefusal | null {
  const taken =
    holder !== null && (swapWith === null || !sameId(swapWith, holder.id))
      ? numberTaken(holder.id)
      : null;
  if (number < MIN_NUMBER || number > MAX_NUMBER) {
    return { kind: "outOfRange" };
  }
  if (ownKidsMove) {
    return belowFloor(withNumber(channel, number), number, catalog) ?? taken;
  }
  if (inRange(BAND_NUMBERS.kids, number) && !isKidChannel(channel)) {
    return { kind: "kidsBandOnly" };
  }
  if (leavesKids(channel, number)) return { kind: "kidsBandOnly" };
  return belowFloor(channel, number, catalog) ?? taken;
}

// Whether `channel`, a kid channel now, would not be one at `number` (a kid key stays kid at any number).
function leavesKids(channel: LineupChannel, number: number): boolean {
  return isKidChannel(channel) && !isKidChannel(withNumber(channel, number));
}

// The holder takes the edited channel's old number, or one of its own bands' free ones if that had none.
function swapped(
  lineup: Lineup,
  channel: LineupChannel,
  holder: LineupChannel,
  number: number,
  catalog: StarterCatalogView,
): EditOutcome {
  const old = channelNumber(channel);
  const holderIsKid = isKidChannel(holder);
  if (old !== null && inRange(BAND_NUMBERS.kids, old) && !holderIsKid) {
    return refused({ kind: "kidsBandOnly" });
  }
  const moved = withNumber(channel, number);
  // Looking for the holder's number: the edited channel already has the new one, the holder keeps its default.
  const others = lineup.channels.map((it) => {
    if (sameId(it.id, channel.id)) return moved;
    if (sameId(it.id, holder.id))
      return copyChannel(holder, { numberOverride: null });
    return it;
  });
  const holderNumber =
    old ?? FreeNumbers.lowest(others, holder, holderIsKid, catalog);
  const taken = holderNumber === null ? null : withNumber(holder, holderNumber);
  // The holder never goes below its floor, at the old number or at one found for it (#1097; one message).
  const problem: EditRefusal | null =
    holderNumber === null
      ? { kind: "noFreeNumber" }
      : belowFloor(holder, holderNumber, catalog);
  if (problem !== null) return refused(problem);
  if (taken === null) return refused({ kind: "noFreeNumber" });
  // A swap never changes the holder's kid status: a kid channel that would leave the band stays put.
  if (holderIsKid && !isKidChannel(taken)) {
    return refused({ kind: "kidsBandOnly" });
  }
  return appliedLineup(replaced(lineup, moved, taken));
}

// The override that shows the channel at `number`: none when that is its default.
function withNumber(channel: LineupChannel, number: number): LineupChannel {
  const override = number === channel.defaultNumber ? null : number;
  return copyChannel(channel, { numberOverride: override });
}

function replaced(lineup: Lineup, ...changed: LineupChannel[]): Lineup {
  const byId = new Map(changed.map((c) => [c.id.value, c] as const));
  return copyLineup(lineup, {
    channels: lineup.channels.map((c) => byId.get(c.id.value) ?? c),
  });
}

// An opt-in starter, or a custom copy of an adult one (its rules carry the adult mark, #90): switching either on asks
// first.
export function isOptIn(
  channel: LineupChannel,
  catalog: StarterCatalogView,
): boolean {
  const source = channel.source;
  if (source.kind === "custom") return isAdultMarked(source.rules);
  return (
    source.kind === "starter" &&
    catalog.recipes.some((r) => r.key === source.recipeKey && r.optIn)
  );
}

export const LineupEdits = {
  MIN_NUMBER,
  MAX_NUMBER,
  apply,
  firstFreeCustom,
  freeCustomNumbers,
} as const;
