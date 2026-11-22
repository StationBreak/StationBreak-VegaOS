// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { ChannelId } from "../../model/channelId";
import { orderingMode, type ChannelRules } from "../../rules/types";
import { valueEquals } from "../valueEquals";
import { isKidChannel } from "./kidStatus";
import {
  canHoldAddedMark,
  channelNumber,
  createLineup,
  createLineupChannel,
  customSource,
  maxViewerChoice,
  type ChannelSourceCustom,
  type CurationBasis,
  type Lineup,
  type LineupChannel,
  type ViewerChoice,
} from "./lineup";
import { lineupDayEndingAt, startsAfter } from "./lineupDay";
import { inRange, LineupDefaults, type IntRange } from "./lineupDefaults";
import { withBasisFor } from "./lineupRoll";
import { copyRules } from "./planning";
import { BAND_NUMBERS, type StarterCatalogView } from "./recipe";
import { StarterCatalog } from "./starterCatalog";

// Edits to a lineup (spec 21): pure, and the result always keeps the `Lineup` invariants. Nothing here checks the
// household cap; the user may switch on as many channels as they like. A port of LineupEdits.kt; a Kotlin `copy` goes
// through `createLineup`, `createLineupChannel` and `copyRules`, so it is checked again as the Kotlin `init` is.

/** "Use my collections" on or off (spec 23): a lineup-level edit, not a channel's. It starts at the next boundary. */
export interface UseMyCollectionsEdit {
  readonly kind: "useMyCollections";
  readonly on: boolean;
}

/** `confirmedOptIn` must be true to switch on an opt-in (adult) starter. */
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
 * Adds a custom channel, switched on. `number` null means "the first free one", worked out inside `LineupEdits.apply`:
 * from 600 for grown-up, 1..99 when `kids`. A given number decides alone whether the channel is a kid channel (1..99);
 * `kids` with a number outside that band is refused. A given number may be one the catalog retired; only the automatic
 * pick skips those.
 */
export interface AddCustomEdit {
  readonly kind: "addCustom";
  readonly id: ChannelId;
  readonly rules: ChannelRules;
  readonly number: number | null;
  readonly kids: boolean;
}

/**
 * Replaces a custom channel's rules and number; with `swapWith`, that channel, which holds `number`, takes the old
 * number. The stored seed is kept, whatever seed `rules` has: a reshuffle is `ReseedEdit`, never a side effect. The
 * channel itself may move into 1..99 (it becomes a kid channel by number) or out of it; a swap that would send another,
 * grown-up channel into 1..99 is refused. `number` null means the first free one in the Kids band when `kids`, else in
 * the custom band; a channel that already has a number in the requested side keeps that number. A swap never changes
 * the holder's kid status, so one that would take a kid holder out of the band is refused.
 */
export interface ReplaceCustomEdit {
  readonly kind: "replaceCustom";
  readonly id: ChannelId;
  readonly rules: ChannelRules;
  readonly number: number | null;
  readonly swapWith: ChannelId | null;
  readonly kids: boolean;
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
export type LineupEdit = UseMyCollectionsEdit | ChannelEdit;

export function useMyCollectionsEdit(on: boolean): UseMyCollectionsEdit {
  return { kind: "useMyCollections", on };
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
  readonly kids: boolean;
}): AddCustomEdit {
  return {
    kind: "addCustom",
    id: input.id,
    rules: input.rules,
    number: input.number,
    kids: input.kids,
  };
}

export function replaceCustomEdit(input: {
  readonly id: ChannelId;
  readonly rules: ChannelRules;
  readonly number: number | null;
  readonly swapWith?: ChannelId | null;
  readonly kids: boolean;
}): ReplaceCustomEdit {
  return {
    kind: "replaceCustom",
    id: input.id,
    rules: input.rules,
    number: input.number,
    swapWith: input.swapWith ?? null,
    kids: input.kids,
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
  /** An opt-in starter needs the user's confirmation to switch on. */
  | { readonly kind: "optInNotConfirmed" }
  /** The channel is the only one switched on. */
  | { readonly kind: "lastOn" }
  /** The channel has no number and none is free in its bands. */
  | { readonly kind: "noFreeNumber" }
  /** The number is outside `LineupEdits.MIN_NUMBER`..`LineupEdits.MAX_NUMBER`. */
  | { readonly kind: "outOfRange" }
  /** The edit is for a custom channel and this one is not. */
  | { readonly kind: "notCustom" }
  /** A reseed is for a channel that plays in a shuffle, and this one does not. */
  | { readonly kind: "notShuffle" }
  /** A channel already has the ID of the channel to add. */
  | { readonly kind: "idTaken" }
  /** The numbers 1 to 99 are for kid channels. */
  | { readonly kind: "kidsBandOnly" }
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
const MAX_NUMBER = 999;

function refused(refusal: EditRefusal): EditOutcome {
  return { kind: "refused", refusal };
}

function appliedLineup(lineup: Lineup): EditOutcome {
  return { kind: "applied", lineup };
}

function sameId(a: ChannelId, b: ChannelId): boolean {
  return a.value === b.value;
}

function copyChannel(
  channel: LineupChannel,
  changes: Partial<LineupChannel>,
): LineupChannel {
  return createLineupChannel({ ...channel, ...changes });
}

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
  const outcome =
    edit.kind === "useMyCollections"
      ? appliedLineup(copyLineup(lineup, { useMyCollections: edit.on }))
      : applyChannelEdit(lineup, edit, nowMs, boundaryMs, catalog);
  if (outcome.kind !== "applied") return outcome;
  const keys = new Set(catalog.recipes.map((r) => r.key));
  return appliedLineup(
    withBasisFor(lineup, outcome.lineup, nowMs, boundaryMs, keys),
  );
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
  kids: boolean,
  catalog: StarterCatalogView = StarterCatalog,
): number | null {
  return freeCustomNumbers(lineup, kids, catalog)[0] ?? null;
}

/**
 * Every number free for a new custom channel, lowest first: in the Kids band when `kids`, else in
 * `LineupDefaults.CUSTOM_NUMBERS`. Free means no channel has it as a default or an override and `catalog` has not
 * retired it.
 */
function freeCustomNumbers(
  lineup: Lineup,
  kids: boolean,
  catalog: StarterCatalogView = StarterCatalog,
): number[] {
  const used = new Set<number>();
  for (const c of lineup.channels) {
    if (c.defaultNumber !== null) used.add(c.defaultNumber);
    if (c.numberOverride !== null) used.add(c.numberOverride);
  }
  const range = kids ? BAND_NUMBERS.kids : LineupDefaults.CUSTOM_NUMBERS;
  return [...numbersOf(range)].filter(
    (n) => !used.has(n) && !catalog.retiredNumbers.has(n),
  );
}

function addCustom(
  lineup: Lineup,
  edit: AddCustomEdit,
  nowMs: bigint,
  catalog: StarterCatalogView,
): EditOutcome {
  const number = edit.number ?? firstFreeCustom(lineup, edit.kids, catalog);
  if (lineup.channels.some((c) => sameId(c.id, edit.id))) {
    return refused({ kind: "idTaken" });
  }
  if (number === null) return refused({ kind: "noFreeNumber" });
  const refusal = newNumberRefusal(lineup, number, edit.kids);
  if (refusal !== null) return refused(refusal);
  const channel = createLineupChannel({
    id: edit.id,
    defaultNumber: null,
    numberOverride: number,
    nameOverride: null,
    state: "on",
    source: customSource(edit.rules),
    onSinceMs: nowMs,
  });
  return appliedLineup(
    copyLineup(lineup, { channels: [...lineup.channels, channel] }),
  );
}

// Why `number` cannot be a new custom channel's: out of range, held, or not a kids number for a kids request.
function newNumberRefusal(
  lineup: Lineup,
  number: number,
  kids: boolean,
): EditRefusal | null {
  const holder = lineup.channels.find((c) => channelNumber(c) === number);
  if (number < MIN_NUMBER || number > MAX_NUMBER) {
    return { kind: "outOfRange" };
  }
  if (holder !== undefined) return numberTaken(holder.id);
  if (kids && !inRange(BAND_NUMBERS.kids, number)) {
    return { kind: "kidsBandOnly" };
  }
  return null;
}

// The stored seed stays; the number moves by the rules of SetNumber, on a lineup that already has the new rules.
function replaceCustom(
  lineup: Lineup,
  channel: LineupChannel,
  edit: ReplaceCustomEdit,
  catalog: StarterCatalogView,
): EditOutcome {
  if (channel.source.kind !== "custom") return refused({ kind: "notCustom" });
  const stored: ChannelSourceCustom = channel.source;
  const rules = copyRules(edit.rules, { seed: stored.rules.seed });
  const changed = copyChannel(channel, { source: customSource(rules) });
  const number =
    edit.number ?? keptOrFirstFree(lineup, channel, edit.kids, catalog);
  if (number === null) return refused({ kind: "noFreeNumber" });
  if (edit.kids && !inRange(BAND_NUMBERS.kids, number)) {
    return refused({ kind: "kidsBandOnly" });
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

// The channel's own number when it is already in the requested band, else the first free one of that band.
function keptOrFirstFree(
  lineup: Lineup,
  channel: LineupChannel,
  kids: boolean,
  catalog: StarterCatalogView,
): number | null {
  const current = channelNumber(channel);
  const inBand =
    current !== null && inRange(BAND_NUMBERS.kids, current) === kids;
  return inBand ? current : firstFreeCustom(lineup, kids, catalog);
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
    copyChannel(channel, {
      source: customSource(copyRules(stored.rules, { seed })),
    }),
  );
}

// Only a shuffle takes a new seed to a new order: rotation, in order and a copied built-in's own orders do not.
function shuffles(rules: ChannelRules): boolean {
  return orderingMode(rules) === "shuffle";
}

function removeCustom(lineup: Lineup, channel: LineupChannel): EditOutcome {
  const onCount = lineup.channels.filter((c) => c.state === "on").length;
  if (channel.source.kind !== "custom") return refused({ kind: "notCustom" });
  if (channel.state === "on" && onCount === 1) {
    return refused({ kind: "lastOn" });
  }
  return appliedLineup(without(lineup, channel.id));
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
  const onCount = lineup.channels.filter((c) => c.state === "on").length;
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
  if (channel.state === "on" && onCount === 1) {
    return refused({ kind: "lastOn" });
  }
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
  const refusal = numberRefusal(channel, number, holder, swapWith, ownKidsMove);
  if (refusal !== null) return refused(refusal);
  if (channelNumber(channel) === number) return appliedLineup(lineup);
  if (holder === null) return applied(lineup, withNumber(channel, number));
  return swapped(lineup, channel, holder, number, catalog);
}

// Why `channel` cannot take `number`, held by `holder` (or free). Kids off is the owner's explicit switch
// (ReplaceCustom, `ownKidsMove`), never a renumber, and only a kid channel moves into the Kids band.
function numberRefusal(
  channel: LineupChannel,
  number: number,
  holder: LineupChannel | null,
  swapWith: ChannelId | null,
  ownKidsMove: boolean,
): EditRefusal | null {
  const holderNotSwapped =
    holder !== null && (swapWith === null || !sameId(swapWith, holder.id));
  if (number < MIN_NUMBER || number > MAX_NUMBER) {
    return { kind: "outOfRange" };
  }
  if (ownKidsMove) {
    return holder !== null && holderNotSwapped ? numberTaken(holder.id) : null;
  }
  if (inRange(BAND_NUMBERS.kids, number) && !isKidChannel(channel)) {
    return { kind: "kidsBandOnly" };
  }
  if (leavesKids(channel, number)) return { kind: "kidsBandOnly" };
  if (holder !== null && holderNotSwapped) return numberTaken(holder.id);
  return null;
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

function isOptIn(channel: LineupChannel, catalog: StarterCatalogView): boolean {
  const source = channel.source;
  return (
    source.kind === "starter" &&
    catalog.recipes.some((r) => r.key === source.recipeKey && r.optIn)
  );
}

// Finding the number a channel takes when it has none.
const FreeNumbers = {
  // Where a grown-up channel looks for a number once its own band is full.
  ANY_GROWN_UP: {
    first: BAND_NUMBERS.general.first,
    last: MAX_NUMBER,
  } as IntRange,

  // The lowest number free in the channel's own band, then (for a grown-up channel) anywhere from 100; free means no
  // channel has it as a default or an override and the catalog has not retired it.
  lowest(
    channels: readonly LineupChannel[],
    channel: LineupChannel,
    isKid: boolean,
    catalog: StarterCatalogView,
  ): number | null {
    const used = new Set<number>(catalog.retiredNumbers);
    for (const c of channels) {
      if (c.defaultNumber !== null) used.add(c.defaultNumber);
      if (c.numberOverride !== null) used.add(c.numberOverride);
    }
    const own = bandRangeOf(channel, catalog);
    const ranges: IntRange[] = isKid
      ? [BAND_NUMBERS.kids]
      : [...(own === null ? [] : [own]), FreeNumbers.ANY_GROWN_UP];
    for (const range of ranges) {
      for (const n of numbersOf(range)) {
        if (!used.has(n)) return n;
      }
    }
    return null;
  },
} as const;

function bandRangeOf(
  channel: LineupChannel,
  catalog: StarterCatalogView,
): IntRange | null {
  const source = channel.source;
  switch (source.kind) {
    case "starter": {
      const recipe = catalog.recipes.find((r) => r.key === source.recipeKey);
      return recipe === undefined ? null : BAND_NUMBERS[recipe.band];
    }
    case "leftovers":
      return BAND_NUMBERS.general;
    case "custom":
      return LineupDefaults.CUSTOM_NUMBERS;
    case "unusable":
      return null;
  }
}

export const LineupEdits = {
  MIN_NUMBER,
  MAX_NUMBER,
  apply,
  firstFreeCustom,
  freeCustomNumbers,
} as const;
