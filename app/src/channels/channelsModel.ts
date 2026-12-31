// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { channelId, isOptIn, isViewerCustom } from "@stationbreak/core";
import { formatClock } from "../guide/guideDetails";
import { PRO_ENTITLED, proLockedIds } from "../kids/proGate";
import {
  channelNumber,
  type Lineup,
  type LineupChannel,
  type ShelfReason,
} from "@stationbreak/core";
import {
  clearNumberEdit,
  LineupEdits,
  setNumberEdit,
  switchOffEdit,
  switchOnEdit,
  type ChannelEdit,
  type EditRefusal,
} from "@stationbreak/core";
import { isKidChannel } from "@stationbreak/core";
import { displayName } from "@stationbreak/core";
import { BAND_NUMBERS, bandOf } from "@stationbreak/core";
import { StarterCatalog } from "@stationbreak/core";
import { choicesAfter, type ViewerChoices } from "./viewerChoices";
import { copyRefusalText } from "./channelCopy";
import { markKeyOfChannel } from "../marks/markKey";

// The Channels screen's model (spec 21, channel management): the rows the screen lists, the actions a row offers, the
// copy of every panel, the number picker, and one key press at a time. Pure: no React, no clock (every time comes from
// the context), no storage, no logging.
//
// The context holds the real, already-planned lineup with every channel's state on it, so the rows come straight from
// `lineup.channels` and there is no managed lineup to build.
//
// Every change goes through the core's `LineupEdits.apply`, as every other edit in the app does, and the choices to
// store afterwards come from `choicesAfter`. Nothing here writes anything: one key press gives a new screen and the
// effects the caller carries out. The screen handed in is never changed.

// --- the shapes -------------------------------------------------------------------------------------------------------

/** The three groups a row is listed in: on the air, on the shelf, or switched off by the viewer. */
export type ChannelGroup = "on" | "shelf" | "off";

/**
 * One row of the screen. `reason` is why a channel that is on has nothing to air today (the day's hidden reason code),
 * `shelfReason` why a shelved channel sits there, and `hasOverride` whether the number shown is the viewer's rather
 * than the channel's own.
 */
export interface ChannelRow {
  /** The channel's ID text. */
  readonly id: string;
  /** The number the channel is shown at; null while it has none. */
  readonly number: number | null;
  /**
   * The core's display name (`displayName`, as the guide shows it): the name override, else the channel rules' name (text
   * that can come from outside the app), else the catalog or leftovers recipe's name, else the recipe key; cleaned for
   * the copy (`cleanName`), and the ID text when nothing is left.
   */
  readonly name: string;
  readonly group: ChannelGroup;
  readonly kid: boolean;
  /** Fire's `labelsOf`: "(Tots, Custom)" after the name, "" when there is nothing to say. */
  readonly labels: string;
  readonly optIn: boolean;
  /** A built-in, which can be copied into a channel of the viewer's own. */
  readonly starter: boolean;
  /** A channel of the viewer's own, which can be edited. */
  readonly custom: boolean;
  /** The hidden reason code of an "on" row with nothing to air; null otherwise. */
  readonly reason: string | null;
  /** Switched on since the screen opened, so nothing is planned for it yet (Fire `gettingReady`): no Watch. */
  readonly gettingReady: boolean;
  readonly shelfReason: ShelfReason | null;
  /** When an "on" row with nothing to air yet starts (the next day start); null otherwise. */
  readonly startsAtMs: number | null;
  /** When an "on" row leaves the guide; null when it stays. */
  readonly leavesAtMs: number | null;
  readonly hasOverride: boolean;
  /** The key of the channel's mark (a starter or leftovers recipe key); null for a custom channel, which shows initials. */
  readonly markKey: string | null;
  /** Its actions say why it cannot be edited (Fire `NEWER_APP`). */
  readonly newerApp?: boolean;
}

/** The number picker: three digits, and which of them the focus is on. */
export interface Picker {
  readonly digits: readonly [number, number, number];
  readonly at: 0 | 1 | 2;
}

/** An open panel: a row's actions, the consent question, the number picker, the swap question, or the Pro note. */
export type Panel =
  | { readonly kind: "actions"; readonly id: string }
  | { readonly kind: "confirmOptIn"; readonly id: string }
  | { readonly kind: "number"; readonly id: string }
  /** What was chosen is part of Pro (Fire `NeedsPro`): told, not asked. */
  | {
      readonly kind: "pro";
      readonly id: string;
      readonly need: "reshape" | "reset";
    }
  | {
      readonly kind: "swap";
      /** The channel that would take the number. */
      readonly id: string;
      /** The number the question is about, or null when the handler has not said. */
      readonly number: number | null;
      /** The ID of the channel that holds it. */
      readonly holder: string;
      /** The holder's name, for the question's copy. */
      readonly holderName: string;
      /** True when the question was raised by "back to the default number" rather than by a number the viewer typed. */
      readonly toDefault: boolean;
    };

/** What a key press asks the caller to do; nothing here does it. */
export type Effect =
  | {
      readonly kind: "save";
      readonly choices: ViewerChoices;
      /** The change itself, for a lineup that stores it (`run.edit`). */
      readonly edit: ChannelEdit;
    }
  | { readonly kind: "watch"; readonly channelId: string }
  /** Up or Down past the sheet's actions scrolls what is above them (Fire `scrollSheet`). */
  | { readonly kind: "scrollSheet"; readonly down: boolean }
  | { readonly kind: "close" }
  | { readonly kind: "reset" }
  | { readonly kind: "copy"; readonly channelId: string }
  | { readonly kind: "edit"; readonly channelId: string }
  | { readonly kind: "new" }
  /** The "Use my collections" switch was turned to `on` (Fire `HouseholdLine`): the caller stores it and plans with it. */
  | { readonly kind: "household"; readonly on: boolean };

/** One key press: the screen it leaves behind and what the caller must do about it. */
export interface KeyOutcome {
  readonly screen: ChannelsScreen;
  readonly effects: readonly Effect[];
}

/** The focus stop of the "Use my collections" switch, ahead of the rows (Fire `ChannelsFocus.Household`). */
export const HOUSEHOLD_FOCUS = "household";

/** The focus stop of "New channel", between the switch and the rows (Fire `ChannelsFocus.New`). */
export const NEW_FOCUS = "new";

/**
 * The screen's own state. `focus` is a row ID, "household" for the switch that stands before the rows, "new" for New
 * channel under it, or "reset" for the Reset channels row that stands after them.
 */
export interface ChannelsScreen {
  readonly lineup: Lineup;
  readonly rows: readonly ChannelRow[];
  /** Each row's position by its ID, in a case-sensitive map: two IDs that differ only in case are two IDs. */
  readonly rowIndex: ReadonlyMap<string, number>;
  /** The viewer's choices the screen was opened over, and the ones to store after each applied edit. */
  readonly choices: ViewerChoices;
  readonly focus: string;
  /** The "Use my collections" switch as the viewer has it now (the lineup's flag until they turn it). */
  readonly household: boolean;
  readonly panel: Panel | null;
  /** The channel whose properties sheet is open over the list (Fire `ChannelsUi.about`), or null. A panel opens over it. */
  readonly about: string | null;
  /** Opened from the guide on one channel's sheet (Fire `sheetOnly`): leaving the sheet leaves the screen. */
  readonly toGuide: boolean;
  /** The focused choice of the open panel, of the properties sheet, or of the reset question. */
  readonly choice: number;
  readonly picker: Picker | null;
  /** The line under the list: why the last key changed nothing. Cleared by the next key. */
  readonly message: string;
  readonly confirmingReset: boolean;
  /** True once an edit has applied on this screen, so the caller knows to store the choices. */
  readonly changed: boolean;
  /** Nothing may be changed (Fire's `LineupAccess.ReadOnly`): the actions that reshape are not offered. */
  readonly readOnly: boolean;
  /** `ctx.canCopy`. */
  readonly canCopy: boolean;
}

/** Everything the screen is given. Every time comes from here; the model holds no clock. */
export interface ChannelsContext {
  readonly lineup: Lineup;
  /**
   * Why an "on" channel has nothing to air today, by channel ID text: a hidden reason code (`ChannelDay.hidden`).
   * A channel that airs is absent.
   */
  readonly hidden: ReadonlyMap<string, string>;
  readonly nowMs: bigint;
  /** The next broadcast day's start, which the edits that change the on-set need. */
  readonly boundaryMs: bigint;
  /** The lineup today's days are planned from, when it can be older than `lineup` (a replan has not landed). */
  readonly planned?: Lineup;
  /** True where a copy can be saved (a stored lineup). */
  readonly canCopy?: boolean;
}

/** The keys the screen reads. Any other key is the caller's business. */
export type ChannelKey = "up" | "down" | "left" | "right" | "OK" | "back";

/** An action a row offers. */
export type ChannelAction =
  | "watch"
  | "switchOn"
  | "switchOff"
  | "changeNumber"
  | "defaultNumber"
  | "copy"
  | "edit"
  | "about";

/** A choice in a panel: a row's action, or the pair every question offers. */
export type PanelChoice = ChannelAction | "confirm" | "cancel";

// --- the rows ---------------------------------------------------------------------------------------------------------

/** The group a channel is listed in: On, the shelf, or Off for one the viewer switched off. */
function groupOf(channel: LineupChannel, nowMs: bigint): ChannelGroup {
  // One whose time to leave has passed is on the shelf already (Fire `shownState`).
  if (channel.state === "on") {
    return channel.leavesAtMs !== null && channel.leavesAtMs <= nowMs
      ? "shelf"
      : "on";
  }
  if (channel.state === "userHidden") return "off";
  return "shelf";
}

function groupRank(group: ChannelGroup): number {
  if (group === "on") return 0;
  if (group === "off") return 2;
  return 1;
}

export const NEWER_APP_LINE =
  "Made by a newer version of the app. Update the app to edit or delete it.";

/** A channel of the viewer's own that this version cannot read (Fire `UnusableCustom`). */
export function fromNewerApp(channel: LineupChannel): boolean {
  if (channel.source.kind !== "unusable") return false;
  try {
    return JSON.parse(channel.source.rawJson)?.kind === "custom";
  } catch {
    return false;
  }
}

/** Fire `labelsOf` (channels_label_*): Tots for a kids channel, then the kind when it is not a starter. */
function labelsOf(channel: LineupChannel): string {
  const parts: string[] = [];
  if (isKidChannel(channel)) parts.push("Tots");
  switch (channel.source.kind) {
    case "leftovers":
      parts.push("Everything else");
      break;
    case "custom":
      parts.push("Custom");
      break;
    case "unusable":
      parts.push("Can't be read");
      break;
    default:
      break;
  }
  return parts.length === 0 ? "" : `(${parts.join(", ")})`;
}

/**
 * One row, straight from its lineup channel. The name is cleaned before it can reach any copy on the screen (the row,
 * the consent question, the swap question), and a name with nothing left of it falls back to the channel's ID text.
 */
function rowOf(channel: LineupChannel, ctx: ChannelsContext): ChannelRow {
  const id = channel.id.value;
  const number = channelNumber(channel);
  const group = groupOf(channel, ctx.nowMs);
  const reason = group === "on" ? (ctx.hidden.get(id) ?? null) : null;
  const gettingReady =
    group === "on" && channelOf(ctx.planned ?? ctx.lineup, id)?.state !== "on";
  const leavesAtMs =
    group === "on" && channel.leavesAtMs !== null
      ? Number(channel.leavesAtMs)
      : null;
  const defaultNumber = channel.defaultNumber;
  // The core's own name for the channel, as the guide shows it: its override, its recipe's name (a leftovers channel's
  // from the leftovers recipes, #126), or its rules' name.
  const cleaned = cleanName(displayName(channel, StarterCatalog));
  return {
    id,
    number,
    name: cleaned === "" ? id : cleaned,
    group,
    kid: isKidChannel(channel),
    labels: labelsOf(channel),
    optIn: isOptIn(channel, StarterCatalog),
    starter: channel.source.kind === "starter",
    custom: channel.source.kind === "custom",
    reason,
    gettingReady,
    // A row that is off, or still on until it leaves, explains no shelf.
    shelfReason:
      group === "off" || leavesAtMs !== null ? null : channel.shelfReason,
    // A channel switched on for the next day start is empty until then: it says when (Fire).
    startsAtMs:
      !gettingReady && reason === "EmptyToday" && channel.onSinceMs > ctx.nowMs
        ? Number(channel.onSinceMs)
        : null,
    leavesAtMs,
    hasOverride:
      defaultNumber !== null && number !== null && number !== defaultNumber,
    markKey: markKeyOfChannel(channel),
    ...(fromNewerApp(channel) && { newerApp: true }),
  };
}

/** The order of the rows: group first, then number, a channel with no number last. */
function sortKeyOf(row: ChannelRow): number {
  return groupRank(row.group) * 10000 + (row.number ?? 1000);
}

/**
 * The rows of `lineup`: every channel, in its group, each group by number with a numberless channel last, and any two
 * that tie in the order the lineup holds them. Without Pro, the custom channels past the free number are kept in the
 * lineup and not listed (Fire `ProLock.kt`).
 */
export function rowsOf(lineup: Lineup, ctx: ChannelsContext): ChannelRow[] {
  const locked = proLockedIds(lineup);
  const rows = lineup.channels
    .filter((channel) => !locked.has(channel.id.value))
    .map((channel) => rowOf(channel, ctx));
  const keyed = rows.map((row, at) => ({ row, at, key: sortKeyOf(row) }));
  keyed.sort((a, b) => a.key - b.key || a.at - b.at);
  return keyed.map((entry) => entry.row);
}

/** The row with `id`, or null. Case matters: an ID differing only in case is another ID. */
function rowById(rows: readonly ChannelRow[], id: string): ChannelRow | null {
  return rows.find((row) => row.id === id) ?? null;
}

/** The channel of `lineup` with `id`, or null. */
function channelOf(lineup: Lineup, id: string): LineupChannel | null {
  return lineup.channels.find((channel) => channel.id.value === id) ?? null;
}

/** The number the channel with `id` is shown at, or null. */
function numberOf(lineup: Lineup, id: string): number | null {
  const channel = channelOf(lineup, id);
  return channel === null ? null : channelNumber(channel);
}

/** The channel's own default number, or null. */
function defaultNumberOf(lineup: Lineup, id: string): number | null {
  const channel = channelOf(lineup, id);
  return channel === null ? null : channel.defaultNumber;
}

/** The name of the row with `id`, or "". The rows are built with cleaned names, so this is one too. */
function nameOf(screen: ChannelsScreen, id: string): string {
  return rowById(screen.rows, id)?.name ?? "";
}

// --- the actions of a row ---------------------------------------------------------------------------------------------

/**
 * What the actions panel of `row` offers, in order. A channel that is on offers Watch only when it has something to
 * air and is not still getting ready; the way back to the default number is offered only once the viewer has given one.
 */
export function actionsOf(row: ChannelRow, canCopy = false): ChannelAction[] {
  const actions: ChannelAction[] = [];
  if (row.group === "on") {
    if (row.reason === null && !row.gettingReady) actions.push("watch");
    actions.push("switchOff");
  } else {
    actions.push("switchOn");
  }
  if (canCopy && row.starter) actions.push("copy");
  if (canCopy && row.custom) actions.push("edit");
  actions.push("changeNumber");
  if (row.hasOverride) actions.push("defaultNumber");
  actions.push("about");
  return actions;
}

// --- the copy ---------------------------------------------------------------------------------------------------------

/** The most characters a cleaned name keeps: enough to tell channels apart, short enough for any panel. */
const NAME_MAX = 40;

/**
 * True for the characters no name keeps: the C0 and C1 controls, the bidi controls, the invisible formatting ones and the
 * ones that draw as nothing. Plain ranges rather than Unicode property escapes, which this runtime may not support.
 */
function isDroppedFromName(code: number): boolean {
  if (code <= 0x1f) return true;
  if (code >= 0x7f && code <= 0x9f) return true;
  if (code === 0x061c) return true; // Arabic letter mark
  if (code >= 0x200b && code <= 0x200f) return true; // zero-width characters and the LTR/RTL marks
  if (code >= 0x2028 && code <= 0x202e) return true; // line and paragraph separators, bidi embeddings
  if (code >= 0x2060 && code <= 0x206f) return true; // word joiner, invisible operators, bidi isolates, deprecated
  if (code === 0xfeff) return true; // zero-width no-break space
  if (code >= 0xfff9 && code <= 0xfffb) return true; // interlinear annotation controls
  // Characters that draw as nothing, so a name of only these would look blank (review of #129).
  if (code === 0x00ad || code === 0x034f) return true; // soft hyphen, combining grapheme joiner
  if (code === 0x115f || code === 0x1160) return true; // Hangul Jamo fillers
  if (code === 0x17b4 || code === 0x17b5) return true; // Khmer inherent vowels
  if (code >= 0x180b && code <= 0x180f) return true; // Mongolian selectors and vowel separator
  if (code === 0x3164 || code === 0xffa0) return true; // Hangul fillers
  if (code === 0x2800) return true; // Braille blank
  if (code >= 0xfe00 && code <= 0xfe0f) return true; // variation selectors
  if (code >= 0x1d173 && code <= 0x1d17a) return true; // musical formatting controls
  return code >= 0xe0000 && code <= 0xe0fff; // tags and variation selectors supplement
}

/**
 * A name fit for any copy the screen shows: the C0 and C1 control characters and the bidi controls are dropped, what is
 * left is trimmed, and the whole is cut to `NAME_MAX` characters. The cut is on code point boundaries (`Array.from`), so
 * a name never ends in half a surrogate pair. An empty result is the caller's to replace: a row falls back to the
 * channel's ID text.
 */
export function cleanName(text: string): string {
  const kept = Array.from(text)
    .filter((point) => !isDroppedFromName(point.codePointAt(0) ?? 0))
    .join("")
    .trim();
  const points = Array.from(kept);
  return points.length <= NAME_MAX ? kept : points.slice(0, NAME_MAX).join("");
}

/** Why a channel that is on has nothing to air, or "" for a code this port does not know. */
export function reasonText(reason: string | null): string {
  switch (reason) {
    case "CollectionsNotSynced":
      return "Still reading your collections";
    case "NoMatches":
      return "Nothing in your libraries fits this channel";
    case "NothingMadeForKids":
      return "No rated kids' titles fit this channel";
    case "ChildrensRatingsOnly":
      return "Kids' titles air on the Tots channels";
    case "AllExcluded":
      return "Everything that fits is excluded";
    case "AllBlockedByCeiling":
      return "All above the rating limit, or unrated";
    case "EmptyToday":
      return "Nothing to air today; back when there is";
    case "HouseholdCollectionsOff":
      return 'Needs "Use my collections", which is off';
    case "LibraryNotChosen":
      return "Its library isn't chosen on this TV";
    case "AllFilteredOut":
      return "Everything that fits is filtered out";
    default:
      return "";
  }
}

/** Why a channel sits on the shelf, or "". */
export function shelfText(reason: string | null): string {
  switch (reason) {
    case "empty":
      return "Nothing in your libraries fits this channel yet";
    case "tooThin":
      return "Not enough left once other channels take their shows";
    case "belowCap":
      return "Fits, but your lineup is full. Switch it on to add it.";
    case "noNumber":
      return "There is no free channel number for this channel";
    case "optIn":
      return "Stays off until you switch it on";
    default:
      return "";
  }
}

/** Why an On row has nothing to air: when it starts, else the reason (Fire `reasonTextOf`). */
export function whyText(row: ChannelRow): string {
  return row.startsAtMs === null
    ? reasonText(row.reason)
    : `Starts at ${formatClock(row.startsAtMs)}`;
}

/** The line under an On row's name that says why it has nothing to air (Fire `reasonOf`); "" for any other row. */
export function rowStatus(row: ChannelRow): string {
  if (row.group !== "on") return "";
  return row.gettingReady ? "Getting ready" : whyText(row);
}

/** The note under a row: when an On row leaves, or why a shelved channel is on the shelf (Fire `shelfNoteOf`). */
export function rowNote(row: ChannelRow): string {
  if (row.leavesAtMs !== null) {
    return `Leaves at ${formatClock(row.leavesAtMs)}`;
  }
  return row.group === "shelf" ? shelfText(row.shelfReason) : "";
}

/**
 * The label of a choice in a panel. The confirm choice has none here: the same choice reads Switch on, Swap or Reset,
 * and its label is the panel's own (`confirmText`).
 */
export function choiceText(name: string): string {
  switch (name) {
    case "watch":
      return "Watch";
    case "switchOn":
      return "Switch on";
    case "switchOff":
      return "Switch off";
    case "changeNumber":
      return "Change number";
    case "defaultNumber":
      return "Default number";
    case "copy":
      return "Copy to customise";
    case "edit":
      return "Edit";
    case "about":
      return "About this channel";
    case "cancel":
      return "Cancel";
    default:
      return "";
  }
}

/**
 * The label of the confirm choice of the open panel: the consent question's yes is Switch on and the swap's is Swap;
 * with no panel open, the reset question's is Reset.
 */
export function confirmText(panel: Panel | null): string {
  if (panel === null) return "Reset";
  if (panel.kind === "confirmOptIn") return "Switch on";
  if (panel.kind === "swap") return "Swap";
  return "Reset";
}

/** The name of a group of rows (Fire `channels_group_*`). */
export function groupTitle(group: string): string {
  switch (group) {
    case "on":
      return "On the air";
    case "shelf":
      return "More channels";
    case "off":
      return "Switched off";
    default:
      return "";
  }
}

/** A group's flag, in capitals with how many channels it holds (Fire `channels_group_flag`: "ON THE AIR · 12"). */
export function groupFlagText(group: string, count: number): string {
  return `${groupTitle(group).toUpperCase()} \u00b7 ${count}`;
}

/** What a screen reader says of that flag (Fire `channels_group_spoken`). */
export function groupSpokenText(group: string, count: number): string {
  return `${groupTitle(group)}, ${count} ${count === 1 ? "channel" : "channels"}`;
}

/** The viewer's number bands (Fire `NumberBand`): the engine's Kids, Family and Teen bands are Tots, Kids and Teens; 100 and up is Adults. */
export type NumberBand = "tots" | "kids" | "teens" | "adults";

/** The band a number is in, or null for a row with no number. */
export function numberBandOf(number: number | null): NumberBand | null {
  if (number === null) return null;
  const band = bandOf(number);
  if (band === "kids") return "tots";
  if (band === "family") return "kids";
  if (band === "teen") return "teens";
  return "adults";
}

/** A band's flag within a group (Fire `BandFlag`, `band_flag` and `band_range`): "TOTS \u00b7 1-33", and "ADULTS \u00b7 100+" for the open one. */
export function bandFlagText(band: NumberBand): string {
  switch (band) {
    case "tots":
      return `TOTS \u00b7 ${BAND_NUMBERS.kids.first}-${BAND_NUMBERS.kids.last}`;
    case "kids":
      return `KIDS \u00b7 ${BAND_NUMBERS.family.first}-${BAND_NUMBERS.family.last}`;
    case "teens":
      return `TEENS \u00b7 ${BAND_NUMBERS.teen.first}-${BAND_NUMBERS.teen.last}`;
    case "adults":
      return `ADULTS \u00b7 ${BAND_NUMBERS.general.first}+`;
  }
}

/**
 * The number band a row's stripe shows (Fire `bandOf(number)`): the engine's Kids, Family and Teen bands are the viewer's Tots, Kids
 * and Teens. Null for Adults (100 and up, which has no stripe) and for a row with no number.
 */
export function stripeBandOf(
  number: number | null,
): "tots" | "kids" | "teens" | null {
  const band = numberBandOf(number);
  return band === "adults" ? null : band;
}

/** The Kids band, named as the band the numbers are actually checked against. */
export function kidsBandText(): string {
  const band = BAND_NUMBERS.kids;
  return `Numbers ${band.first} to ${band.last} are for Tots channels.`;
}

export function lastOnText(): string {
  return "Keep at least one channel on.";
}

export function noNumberText(): string {
  return "There is no free number for this channel.";
}

export function failedText(): string {
  return "Something went wrong. Nothing was changed.";
}

/** This port's own copy: the picker can build a number the lineup will not take. */
export function rangeText(): string {
  return `Choose a number from ${LineupEdits.MIN_NUMBER} to ${LineupEdits.MAX_NUMBER}.`;
}

/** Fire `channels_pro_needs_reshape` and `channels_pro_needs_reset`. */
export function proText(need: "reshape" | "reset"): string {
  return need === "reshape"
    ? "Switching channels on and off, and changing their numbers, is part of StationBreak Pro."
    : "Resetting your channels is part of StationBreak Pro.";
}

export function optInText(name: string): string {
  return `${name} shows adult content. Switch it on?`;
}

/**
 * The swap question: a number the viewer typed names the channel that shows it, and the way back to a channel's default
 * number names the holder itself, which may have no number at all.
 */
export function swapText(number: number | null, name: string): string {
  if (number === null) return `${name} has that number. Swap numbers?`;
  return `Channel ${number} is ${name}. Swap numbers?`;
}

export function resetText(): string {
  return "Reset channels? Your numbers and switched-off channels on this TV will be lost.";
}

/** The line for a number below the lowest band the channel may use (Fire `needsText`). */
export function needsText(
  needs: Extract<EditRefusal, { kind: "belowBand" }>["needs"],
): string {
  const first = BAND_NUMBERS[needs].first;
  if (needs === "general") {
    return `Channels ${LineupEdits.MIN_NUMBER}-${first - 1} are reserved for Family Mode stations. Please use a channel in a higher tier.`;
  }
  const tier = needs === "teen" ? "Teens" : "Kids";
  return `${tier} channels start at channel ${first}. Please use a channel in a higher tier.`;
}

export function takenText(): string {
  return "That number is taken.";
}

/** Said where the viewer is to pick another (Fire `builder_number_taken_pick`). */
export function takenPickText(): string {
  return "That number is taken. Choose another.";
}

/** The line for why an edit was refused. */
function refusalText(refusal: EditRefusal): string {
  switch (refusal.kind) {
    case "kidsBandOnly":
      return kidsBandText();
    case "lastOn":
      return lastOnText();
    case "noFreeNumber":
      return noNumberText();
    case "outOfRange":
      return rangeText();
    case "belowBand":
      return needsText(refusal.needs);
    case "numberTaken":
      return takenText();
    default:
      return failedText();
  }
}

// --- the number picker ------------------------------------------------------------------------------------------------

/** As many digits as the biggest channel number has. */
const PICKER_DIGITS = 3;

/** A picker's start clamped to 0 to 999: anything else starts at zero, as a number that is not whole does. */
function clampedNumber(start: number | null): number {
  if (start === null) return 0;
  if (!Number.isInteger(start)) return 0;
  if (start < 0) return 0;
  if (start > 999) return 999;
  return start;
}

function digitsOf(value: number): readonly [number, number, number] {
  const hundreds = Math.floor(value / 100) % 10;
  const tens = Math.floor(value / 10) % 10;
  const ones = value % 10;
  return [hundreds, tens, ones];
}

/** The picker for `start`, zero-padded, with the focus on the first digit. */
export function pickerOf(start: number | null): Picker {
  return { digits: digitsOf(clampedNumber(start)), at: 0 };
}

/** The number the digits make. */
export function pickerValue(picker: Picker): number {
  return picker.digits[0] * 100 + picker.digits[1] * 10 + picker.digits[2];
}

function clampedAt(value: number): 0 | 1 | 2 {
  if (value <= 0) return 0;
  if (value >= PICKER_DIGITS - 1) return 2;
  return 1;
}

/**
 * One key press on the picker: Up and Down step the focused digit (9 wraps to 0 and 0 wraps to 9), Left and Right move
 * the focus, clamped to the first and the last digit. Any other key changes nothing.
 */
export function pickerKey(picker: Picker, key: ChannelKey): Picker {
  const digits: [number, number, number] = [
    picker.digits[0],
    picker.digits[1],
    picker.digits[2],
  ];
  const at = picker.at;
  if (key === "left") return { digits, at: clampedAt(at - 1) };
  if (key === "right") return { digits, at: clampedAt(at + 1) };
  if (key === "up") {
    digits[at] = (digits[at] + 1) % 10;
    return { digits, at };
  }
  if (key === "down") {
    digits[at] = (digits[at] + 9) % 10;
    return { digits, at };
  }
  return { digits, at };
}

// --- the screen -------------------------------------------------------------------------------------------------------

/** Each row's position by its ID, in a case-sensitive map. */
function rowIndexOf(rows: readonly ChannelRow[]): ReadonlyMap<string, number> {
  const index = new Map<string, number>();
  rows.forEach((row, at) => {
    index.set(row.id, at);
  });
  return index;
}

/** The focus stops, top to bottom: the switch, New channel where one can be saved, the rows, then Reset channels. */
function stopsOf(screen: ChannelsScreen): readonly string[] {
  return [
    HOUSEHOLD_FOCUS,
    ...(screen.canCopy ? [NEW_FOCUS] : []),
    ...screen.rows.map((row) => row.id),
    "reset",
  ];
}

/** The screen over `choices`: the rows of `ctx.lineup`, with the focus on the first row (or on Reset when there is none). */
export function openChannels(
  ctx: ChannelsContext,
  choices: ViewerChoices,
  readOnly = false,
  about: string | null = null,
  /** The row to start on, when the sheet is not asked for. */
  focus: string | null = null,
): ChannelsScreen {
  const rows = rowsOf(ctx.lineup, ctx);
  const first = rows[0];
  const opened = about === null ? null : rowById(rows, about);
  const started = focus === null ? null : rowById(rows, focus);
  return {
    lineup: ctx.lineup,
    rows,
    rowIndex: rowIndexOf(rows),
    choices,
    focus:
      opened?.id ??
      started?.id ??
      (focus === NEW_FOCUS && ctx.canCopy === true ? NEW_FOCUS : undefined) ??
      (focus === "reset" || focus === HOUSEHOLD_FOCUS ? focus : undefined) ??
      first?.id ??
      "reset",
    household: ctx.lineup.useMyCollections,
    panel: null,
    about: opened?.id ?? null,
    toGuide: opened !== null,
    choice: 0,
    picker: null,
    message: "",
    confirmingReset: false,
    changed: false,
    readOnly,
    canCopy: ctx.canCopy === true,
  };
}

/** The focus once channel `id` is deleted (Fire `mended`): the row that takes its place, the last one, else Reset. */
export function focusAfterDelete(
  rows: readonly ChannelRow[],
  id: string,
): string {
  const rest = rows.filter((row) => row.id !== id);
  const at = rows.findIndex((row) => row.id === id);
  return rest[Math.min(at, rest.length - 1)]?.id ?? "reset";
}

// The actions of row `id` that may be taken now: a read-only screen offers only those that change nothing.
function offered(screen: ChannelsScreen, id: string): ChannelAction[] {
  const row = rowById(screen.rows, id);
  const all = row === null ? [] : actionsOf(row, screen.canCopy);
  return screen.readOnly
    ? all.filter((a) => a === "watch" || a === "about")
    : all;
}

/**
 * The screen over a context that has moved on under it (the replan landed): the rows are read again, so a channel
 * switched on stops saying it is getting ready, and the focused choice stays on its action.
 */
export function rereadChannels(
  screen: ChannelsScreen,
  ctx: ChannelsContext,
): ChannelsScreen {
  const rows = rowsOf(screen.lineup, ctx);
  const next = { ...screen, rows, rowIndex: rowIndexOf(rows) };
  const at = panelChoices(next).indexOf(panelChoices(screen)[screen.choice]);
  return { ...next, choice: Math.max(at, 0) };
}

/**
 * The choices under the focus, in the order they are listed: the open panel's, else the properties sheet's (a row's
 * actions but the one that opened it), else the reset question's pair.
 */
export function panelChoices(screen: ChannelsScreen): readonly PanelChoice[] {
  const panel = screen.panel;
  if (panel?.kind === "number") return [];
  if (panel?.kind === "pro") return ["cancel"];
  if (panel?.kind === "confirmOptIn" || panel?.kind === "swap")
    return ["confirm", "cancel"];
  const id = panel?.id ?? screen.about;
  if (id === null) return ["confirm", "cancel"];
  const actions = offered(screen, id).filter(
    (a) => panel !== null || a !== "about",
  );
  return actions.length === 0 ? ["cancel"] : actions;
}

/** The focus one stop up or down, clamped at both ends: the list does not wrap. */
function focusMoved(screen: ChannelsScreen, key: ChannelKey): string {
  const stops = stopsOf(screen);
  // A focus on a row that has gone starts from the first row.
  const found = stops.indexOf(screen.focus);
  const at = found < 0 ? (screen.canCopy ? 2 : 1) : found;
  const to = key === "down" ? at + 1 : at - 1;
  return stops[Math.min(Math.max(to, 0), stops.length - 1)];
}

/** The focused choice one step up or down, clamped: the panels do not wrap. */
function choiceMoved(current: number, total: number, key: ChannelKey): number {
  if (total < 1) return 0;
  let index = current;
  if (key === "down") {
    if (index < total - 1) index += 1;
  } else if (index > 0) {
    index -= 1;
  }
  if (index < 0) index = 0;
  if (index > total - 1) index = total - 1;
  return index;
}

function unchanged(
  screen: ChannelsScreen,
  effects: readonly Effect[] = [],
): KeyOutcome {
  return { screen, effects };
}

// --- one key press ----------------------------------------------------------------------------------------------------

/**
 * One key press in the channels screen: { screen, effects }. The screen handed in is never changed; a new one comes
 * back. Any key clears the last message first.
 */
export function channelsKey(
  screen: ChannelsScreen,
  key: ChannelKey,
  ctx: ChannelsContext,
): KeyOutcome {
  const out: ChannelsScreen = { ...screen, message: "" };
  if (out.confirmingReset) return resetKey(out, key);
  if (out.panel !== null) return panelKey(out, key, ctx);
  if (out.about !== null) return sheetKey(out, key, ctx);
  return listKey(out, key);
}

// The list of rows: moving the focus, leaving, opening a row's actions or the reset question.
function listKey(screen: ChannelsScreen, key: ChannelKey): KeyOutcome {
  if (key === "back") return unchanged(screen, [{ kind: "close" }]);
  if (key === "up" || key === "down") {
    return unchanged({ ...screen, focus: focusMoved(screen, key) });
  }
  if (key === "OK") {
    // Fire refuses both and says why; here the not-editable line under the title is already saying it.
    if (
      screen.readOnly &&
      (screen.focus === HOUSEHOLD_FOCUS ||
        screen.focus === NEW_FOCUS ||
        screen.focus === "reset")
    ) {
      return unchanged(screen);
    }
    if (screen.focus === HOUSEHOLD_FOCUS) {
      const on = !screen.household;
      return unchanged({ ...screen, household: on }, [
        { kind: "household", on },
      ]);
    }
    if (screen.focus === "reset") {
      return PRO_ENTITLED
        ? unchanged({ ...screen, confirmingReset: true, choice: 1 })
        : unchanged(proNote(screen, "reset", "reset"));
    }
    if (screen.focus === NEW_FOCUS) {
      const refusal = copyRefusalText(screen.lineup, false);
      return refusal === null
        ? unchanged(screen, [{ kind: "new" }])
        : unchanged({ ...screen, message: refusal });
    }
    const row = rowById(screen.rows, screen.focus);
    if (row !== null) {
      return unchanged({
        ...screen,
        panel: { kind: "actions", id: row.id },
        choice: 0,
        picker: null,
      });
    }
  }
  return unchanged(screen);
}

// The properties sheet: Back returns to the list, up and down move among its actions, OK takes one.
function sheetKey(
  screen: ChannelsScreen,
  key: ChannelKey,
  ctx: ChannelsContext,
): KeyOutcome {
  if (key === "back") return leaveSheet(screen);
  const last = panelChoices(screen).length - 1;
  if (
    (key === "up" && screen.choice === 0) ||
    (key === "down" && screen.choice === last)
  ) {
    return unchanged(screen, [{ kind: "scrollSheet", down: key === "down" }]);
  }
  return choicesKey(screen, key, ctx);
}

// Off the sheet: to the list, or out of the screen when the sheet is all of it.
function leaveSheet(screen: ChannelsScreen): KeyOutcome {
  if (screen.toGuide) return unchanged(screen, [{ kind: "close" }]);
  return unchanged({ ...screen, about: null, choice: 0 });
}

// Up and down among the choices, clamped; OK takes the focused one.
function choicesKey(
  screen: ChannelsScreen,
  key: ChannelKey,
  ctx: ChannelsContext,
): KeyOutcome {
  const options = panelChoices(screen);
  if (key === "up" || key === "down") {
    return unchanged({
      ...screen,
      choice: choiceMoved(screen.choice, options.length, key),
    });
  }
  if (key === "OK") {
    return choiceKey(screen, options[screen.choice] ?? null, ctx);
  }
  return unchanged(screen);
}

// The Reset channels question, where Cancel is the one under the focus: a reset is hard to take back.
function resetKey(screen: ChannelsScreen, key: ChannelKey): KeyOutcome {
  if (key === "back") {
    return unchanged({ ...screen, confirmingReset: false, choice: 0 });
  }
  if (key === "up" || key === "down") {
    return unchanged({ ...screen, choice: choiceMoved(screen.choice, 2, key) });
  }
  if (key === "OK") {
    const reset = screen.choice === 0;
    const closed: ChannelsScreen = {
      ...screen,
      confirmingReset: false,
      choice: 0,
    };
    // The screen stays up, as Fire's: it says it is choosing while the reset plans.
    if (reset) return unchanged(closed, [{ kind: "reset" }]);
    return unchanged(closed);
  }
  return unchanged(screen);
}

// An open panel: the number picker listens to its own keys, every other panel moves its choice and acts on OK.
function panelKey(
  screen: ChannelsScreen,
  key: ChannelKey,
  ctx: ChannelsContext,
): KeyOutcome {
  const panel = screen.panel;
  if (panel === null) return unchanged(screen);
  if (panel.kind === "number") return numberKey(screen, key, ctx);
  // The Pro note has only its OK, so OK closes it as Back does.
  if (key === "back" || (panel.kind === "pro" && key === "OK")) {
    return unchanged({ ...screen, panel: null, choice: 0, picker: null });
  }
  return choicesKey(screen, key, ctx);
}

// The choices that reshape the planner's lineup (Fire `RESHAPING`).
const RESHAPING: ReadonlySet<PanelChoice> = new Set([
  "switchOn",
  "switchOff",
  "changeNumber",
  "defaultNumber",
]);

/** Whether the viewer may switch and number the channel `id`: with Pro, or one of their own (Fire `viewerMade`). */
function mayReshape(screen: ChannelsScreen, id: string): boolean {
  const channel = channelOf(screen.lineup, id);
  return PRO_ENTITLED || (channel !== null && isViewerCustom(channel));
}

function proNote(
  screen: ChannelsScreen,
  id: string,
  need: "reshape" | "reset",
): ChannelsScreen {
  return {
    ...screen,
    panel: { kind: "pro", id, need },
    choice: 0,
    picker: null,
  };
}

// What the focused choice of a panel, or of the properties sheet, does.
function choiceKey(
  screen: ChannelsScreen,
  name: PanelChoice | null,
  ctx: ChannelsContext,
): KeyOutcome {
  const id = screen.panel?.id ?? screen.about;
  if (id === null || name === null) return unchanged(screen);
  if (name === "cancel") {
    // Over the sheet it closes the panel only; on the sheet itself, the sheet.
    if (screen.panel === null) return leaveSheet(screen);
    return unchanged({ ...screen, panel: null, choice: 0, picker: null });
  }
  if (name === "about") {
    return unchanged({ ...screen, about: id, panel: null, choice: 0 });
  }
  if (name === "watch") {
    return unchanged({ ...screen, panel: null, choice: 0, picker: null }, [
      { kind: "watch", channelId: id },
      { kind: "close" },
    ]);
  }
  if (name === "copy") {
    const refusal = copyRefusalText(
      screen.lineup,
      rowById(screen.rows, id)?.optIn === true,
    );
    const next = { ...screen, panel: null, choice: 0, picker: null };
    if (refusal !== null) return unchanged({ ...next, message: refusal });
    return unchanged(next, [{ kind: "copy", channelId: id }]);
  }
  if (name === "edit") {
    return unchanged({ ...screen, panel: null, choice: 0, picker: null }, [
      { kind: "edit", channelId: id },
    ]);
  }
  if (RESHAPING.has(name) && !mayReshape(screen, id)) {
    return unchanged(proNote(screen, id, "reshape"));
  }
  if (name === "switchOn") {
    return applyEdit(
      screen,
      switchOnEdit(channelId(id), false),
      ctx,
      null,
      false,
    );
  }
  if (name === "switchOff") {
    return applyEdit(screen, switchOffEdit(channelId(id)), ctx, null, false);
  }
  if (name === "changeNumber") {
    const picker = pickerOf(numberOf(screen.lineup, id));
    return unchanged({
      ...screen,
      panel: { kind: "number", id },
      choice: 0,
      picker,
    });
  }
  if (name === "defaultNumber") {
    return applyEdit(
      screen,
      clearNumberEdit(channelId(id), null),
      ctx,
      null,
      false,
    );
  }
  if (name === "confirm") return confirmKey(screen, ctx);
  return unchanged(screen);
}

// The confirm choice: the panel's own yes.
function confirmKey(screen: ChannelsScreen, ctx: ChannelsContext): KeyOutcome {
  const panel = screen.panel;
  if (panel === null) return unchanged(screen);
  const id = panel.id;
  if (panel.kind === "confirmOptIn") {
    return applyEdit(screen, switchOnEdit(channelId(id), true), ctx, id, true);
  }
  if (panel.kind === "swap") {
    if (panel.toDefault) {
      return applyEdit(
        screen,
        clearNumberEdit(channelId(id), channelId(panel.holder)),
        ctx,
        null,
        false,
      );
    }
    const number = panel.number;
    if (number === null) return unchanged(screen);
    return applyEdit(
      screen,
      setNumberEdit(channelId(id), number, channelId(panel.holder)),
      ctx,
      null,
      false,
    );
  }
  return unchanged(screen);
}

// The number panel: its keys go to the picker, and OK offers the number it shows.
function numberKey(
  screen: ChannelsScreen,
  key: ChannelKey,
  ctx: ChannelsContext,
): KeyOutcome {
  const panel = screen.panel;
  if (panel === null) return unchanged(screen);
  const id = panel.id;
  const picker = screen.picker ?? pickerOf(0);
  if (key === "back") {
    return unchanged({ ...screen, panel: null, choice: 0, picker: null });
  }
  if (key === "up" || key === "down" || key === "left" || key === "right") {
    return unchanged({ ...screen, picker: pickerKey(picker, key) });
  }
  if (key === "OK") {
    return applyEdit(
      screen,
      setNumberEdit(channelId(id), pickerValue(picker), null),
      ctx,
      null,
      false,
    );
  }
  return unchanged(screen);
}

// --- applying an edit -------------------------------------------------------------------------------------------------

/**
 * The edit through `LineupEdits.apply`: applied means a new lineup, new rows, the choices to store and a "save" effect;
 * refused means a question, or the copy for why nothing changed. `switchedOnId` and `confirmed` are the consent the
 * consent question just gave, which `choicesAfter` carries into the stored choice.
 */
function applyEdit(
  screen: ChannelsScreen,
  edit: ChannelEdit,
  ctx: ChannelsContext,
  switchedOnId: string | null,
  confirmed: boolean,
): KeyOutcome {
  const outcome = LineupEdits.apply(
    screen.lineup,
    edit,
    ctx.nowMs,
    ctx.boundaryMs,
    StarterCatalog,
  );
  if (outcome.kind === "refused") {
    return refused(screen, edit, outcome.refusal);
  }
  const rows = rowsOf(outcome.lineup, ctx);
  const choices = choicesAfter(
    screen.choices,
    outcome.lineup,
    switchedOnId,
    confirmed,
  );
  const editedId = edit.id.value;
  // The focus follows the row that was edited while that row is still listed.
  const focus = rowById(rows, editedId) === null ? screen.focus : editedId;
  const next: ChannelsScreen = {
    ...screen,
    lineup: outcome.lineup,
    rows,
    rowIndex: rowIndexOf(rows),
    choices,
    focus,
    panel: null,
    choice: 0,
    picker: null,
    changed: true,
  };
  return { screen: next, effects: [{ kind: "save", choices, edit }] };
}

/**
 * Whether a swap is offered for the number the channel `holder` has (Fire `swapOffered`): without Pro only a custom
 * channel the viewer made swaps, so a number any other holds, or one that is not listed, is just taken.
 */
function swapOffered(screen: ChannelsScreen, holder: string): boolean {
  return rowById(screen.rows, holder) !== null && mayReshape(screen, holder);
}

/**
 * A refused edit: the consent question, the swap question, or the copy for why nothing changed. A refusal changes
 * nothing else and has no effects.
 */
function refused(
  screen: ChannelsScreen,
  edit: ChannelEdit,
  refusal: EditRefusal,
): KeyOutcome {
  const id = edit.id.value;
  if (refusal.kind === "optInNotConfirmed") {
    return unchanged({
      ...screen,
      panel: { kind: "confirmOptIn", id },
      choice: 1,
      picker: null,
    });
  }
  if (
    refusal.kind === "numberTaken" &&
    swapOffered(screen, refusal.holder.value)
  ) {
    const holder = refusal.holder.value;
    const toDefault = edit.kind === "clearNumber";
    let number: number | null = null;
    if (edit.kind === "setNumber") number = edit.number;
    if (toDefault) number = defaultNumberOf(screen.lineup, id);
    const panel: Panel = {
      kind: "swap",
      id,
      number,
      holder,
      holderName: nameOf(screen, holder),
      toDefault,
    };
    return unchanged({ ...screen, panel, choice: 0, picker: null });
  }
  return unchanged({
    ...screen,
    panel: null,
    choice: 0,
    picker: null,
    // Fire asks for another number after a typed one; only "Default number" says it shorter.
    message:
      refusal.kind === "numberTaken" && edit.kind === "setNumber"
        ? takenPickText()
        : refusalText(refusal),
  });
}
