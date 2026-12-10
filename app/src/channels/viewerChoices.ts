// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { channelId } from "@stationbreak/core/src/model/channelId";
import {
  channelNumber,
  type Lineup,
  type LineupChannel,
} from "@stationbreak/core/src/engine/lineup/lineup";
import {
  LineupEdits,
  setNumberEdit,
  switchOffEdit,
  switchOnEdit,
  type ChannelEdit,
  type EditOutcome,
} from "@stationbreak/core/src/engine/lineup/lineupEdits";

// The viewer's channel choices (spec 21, channel management), as this app keeps them: the lineup itself is never stored
// (it is planned afresh from the library), only what the viewer chose about it, and the choices are applied to the freshly
// planned lineup with the core's `LineupEdits`. The same design as the sister Roku app's viewer choices: a channel the planner
// built on its own is not a choice, a channel the viewer switched on or off or renumbered is, and a choice the engine
// refuses (the last channel on, a number another channel holds) is skipped rather than forced.

/** What the viewer chose for one channel. */
export interface ViewerChoice {
  /** The text of a channel ID: 1 to 64 characters of lower-case letters, digits, "-" and ":". */
  readonly id: string;
  /** Switched on by the viewer, or hidden by them; a channel on the shelf is not a choice. */
  readonly state: "on" | "userHidden";
  /** The number the viewer gave the channel, or null for its default number. */
  readonly numberOverride: number | null;
  /**
   * True only when the viewer confirmed switching on an opt-in (adult) channel in the screen's second step. A plain "on"
   * is never consent, so the engine keeps an opt-in channel off until this has been set.
   */
  readonly optInConfirmed: boolean;
}

/** Every choice the viewer has made, at most `MAX_CHOICES` of them. */
export type ViewerChoices = readonly ViewerChoice[];

/** The most choices kept: the catalog has far fewer channels. */
export const MAX_CHOICES = 100;

/** The longest stored text. A list that would need more is not stored, and a stored one longer than this is not read. */
export const MAX_ENCODED_CHARS = 4096;

/** The only version written and read. */
const ENCODED_VERSION = 1;

/** The numbers a channel can be shown at, as the edits allow them. */
const MIN_NUMBER = LineupEdits.MIN_NUMBER;
const MAX_NUMBER = LineupEdits.MAX_NUMBER;

/** The four fields of a choice: exactly the fields an object passed as one may have. */
const CHOICE_FIELDS = [
  "id",
  "state",
  "numberOverride",
  "optInConfirmed",
] as const;

// A channel ID as this file keeps it (as the Roku app's viewer choices have it): no blank, no upper case, and no newline. The
// character class alone already rules a newline out, as `$` without `m` matches only the very end of the text.
const CHOICE_ID = /^[a-z0-9:-]{1,64}$/;

/** Whether `text` is a channel ID this file can store. */
export function isChoiceId(text: unknown): text is string {
  if (typeof text !== "string") return false;
  if (text.includes("\n")) return false;
  return CHOICE_ID.test(text);
}

// A plain object: what a decoded value is and what this file builds, not an array or a class instance.
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

// A whole number a channel can be shown at.
function isWholeNumber(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= MIN_NUMBER &&
    value <= MAX_NUMBER
  );
}

// The choice `value` is, or null when it is not exactly one. The four fields, no more and no less.
function checkedChoice(value: unknown): ViewerChoice | null {
  if (!isPlainRecord(value)) return null;
  const keys = Object.keys(value);
  if (keys.length !== CHOICE_FIELDS.length) return null;
  if (!CHOICE_FIELDS.every((field) => keys.includes(field))) return null;
  const id: unknown = value["id"];
  if (!isChoiceId(id)) return null;
  const state: unknown = value["state"];
  if (state !== "on" && state !== "userHidden") return null;
  const number: unknown = value["numberOverride"];
  if (number !== null && !isWholeNumber(number)) return null;
  const confirmed: unknown = value["optInConfirmed"];
  if (typeof confirmed !== "boolean") return null;
  // Consent goes with a switch-on alone: consent for a channel that is not on is not a state this file stores.
  if (confirmed && state !== "on") return null;
  return {
    id,
    state,
    numberOverride: number === null ? null : number,
    optInConfirmed: confirmed,
  };
}

/**
 * The checked list of choices, or null when `value` is not one: an array of at most `MAX_CHOICES` plain objects with
 * exactly the four fields, each ID once (case-sensitive), each number once, and consent only with "on". The result is a
 * fresh list of plain objects, so nothing the caller holds can change it.
 */
export function checkChoices(value: unknown): ViewerChoices | null {
  if (!Array.isArray(value)) return null;
  if (value.length > MAX_CHOICES) return null;
  const ids = new Set<string>();
  const numbers = new Set<number>();
  const out: ViewerChoice[] = [];
  for (const entry of value) {
    const choice = checkedChoice(entry);
    if (choice === null) return null;
    if (ids.has(choice.id)) return null;
    if (choice.numberOverride !== null) {
      if (numbers.has(choice.numberOverride)) return null;
      numbers.add(choice.numberOverride);
    }
    ids.add(choice.id);
    out.push(choice);
  }
  return out;
}

/**
 * The stored text of a checked list: `{"version":1,"choices":[...]}`, the choices in ID order, each with its fields in
 * the order id, state, numberOverride, optInConfirmed. Throws `RangeError` for a list `checkChoices` refuses or one whose
 * text would be longer than `MAX_ENCODED_CHARS`.
 */
export function encodeChoices(choices: ViewerChoices): string {
  const checked = checkChoices(choices);
  if (checked === null) {
    throw new RangeError("The choices are not a list this app can store");
  }
  const text = JSON.stringify({
    version: ENCODED_VERSION,
    choices: byId(checked).map((choice) => ({
      id: choice.id,
      state: choice.state,
      numberOverride: choice.numberOverride,
      optInConfirmed: choice.optInConfirmed,
    })),
  });
  if (text.length > MAX_ENCODED_CHARS) {
    throw new RangeError("The encoded choices are too long to store");
  }
  return text;
}

/**
 * The checked list `text` holds, or [] for anything else: not a string, too long, not JSON, not an object with exactly
 * the keys version and choices, a version other than 1, or choices `checkChoices` refuses. Never throws.
 */
export function decodeChoices(text: unknown): ViewerChoices {
  if (typeof text !== "string") return [];
  if (text.length > MAX_ENCODED_CHARS) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return [];
  }
  if (!isPlainRecord(parsed)) return [];
  const keys = Object.keys(parsed);
  if (keys.length !== 2) return [];
  if (!keys.includes("version") || !keys.includes("choices")) return [];
  if (parsed["version"] !== ENCODED_VERSION) return [];
  return checkChoices(parsed["choices"]) ?? [];
}

/** The choice for channel `id`, or null; the match is exact, and case matters. */
export function choiceFor(
  choices: ViewerChoices,
  id: string,
): ViewerChoice | null {
  return choices.find((choice) => choice.id === id) ?? null;
}

/**
 * What to store after an edit applied to `lineup`: one choice per channel the viewer chose (it was chosen by them, it
 * carries a number of theirs, or it is hidden by them) and that is on the air or hidden, in ID order, at most
 * `MAX_CHOICES`. `switchedOnId` and `confirmed` are the switch-on the screen may just have made through its consent step;
 * consent already stored for a channel that is still on is kept, and consent for a channel that is not on is dropped.
 */
export function choicesAfter(
  previous: ViewerChoices,
  lineup: Lineup,
  switchedOnId: string | null,
  confirmed: boolean,
): ViewerChoices {
  const kept: ViewerChoice[] = [];
  for (const channel of lineup.channels) {
    if (!isTheViewers(channel)) continue;
    const id = channel.id.value;
    // An ID this file cannot store is not storable at all; only a channel from outside the catalog has one.
    if (!isChoiceId(id)) continue;
    const before = choiceFor(previous, id);
    const consentKept =
      before !== null && before.optInConfirmed && before.state === "on";
    const justConfirmed =
      channel.state === "on" && switchedOnId === id && confirmed;
    kept.push({
      id,
      state: channel.state === "on" ? "on" : "userHidden",
      numberOverride: channel.numberOverride,
      optInConfirmed: channel.state === "on" && (justConfirmed || consentKept),
    });
  }
  return byId(kept).slice(0, MAX_CHOICES);
}

// A channel is the viewer's to store while it is on the air or hidden by them and they chose it: a channel the planner
// picked on its own, and one on the shelf, is not theirs to store.
function isTheViewers(channel: LineupChannel): boolean {
  if (channel.state === "userHidden") return true;
  if (channel.state !== "on") return false;
  return channel.chosenByViewer || channel.numberOverride !== null;
}

/**
 * `lineup` with the viewer's choices applied at `nowMs`, `boundaryMs` being the next broadcast day's start, which the
 * edits need: hidden channels off, chosen ones on, then the numbers the viewer gave. A choice the lineup has no channel
 * for, or one the engine refuses, is skipped: the stored choice simply does not apply.
 */
export function applyChoices(
  lineup: Lineup,
  choices: ViewerChoices,
  nowMs: bigint,
  boundaryMs: bigint,
): Lineup {
  // In ID order within each step, an ID this file cannot store left out: no channel has one.
  const ordered = byId(choices).filter((choice) => isChoiceId(choice.id));
  let current = lineup;
  for (const choice of ordered) {
    if (choice.state !== "userHidden") continue;
    current = viaEdit(
      current,
      switchOffEdit(channelId(choice.id)),
      nowMs,
      boundaryMs,
    );
  }
  for (const choice of ordered) {
    if (choice.state !== "on") continue;
    const channel = channelOf(current, choice.id);
    if (channel === null || channel.state === "on") continue;
    current = viaEdit(
      current,
      switchOnEdit(channelId(choice.id), choice.optInConfirmed),
      nowMs,
      boundaryMs,
    );
  }
  for (const choice of ordered) {
    const number = choice.numberOverride;
    if (number === null) continue;
    const channel = channelOf(current, choice.id);
    if (channel === null || channelNumber(channel) === number) continue;
    const outcome = LineupEdits.apply(
      current,
      setNumberEdit(channelId(choice.id), number, null),
      nowMs,
      boundaryMs,
    );
    if (outcome.kind === "applied") {
      current = outcome.lineup;
      continue;
    }
    // Two channels the viewer swapped: each holds the other's number until both move, so neither move alone is allowed.
    // When the holder's own choice is this channel's current number, the two move together as one swap.
    if (outcome.refusal.kind !== "numberTaken") continue;
    const holder = choiceFor(ordered, outcome.refusal.holder.value);
    if (holder === null || holder.numberOverride !== channelNumber(channel)) {
      continue;
    }
    current = viaEdit(
      current,
      setNumberEdit(channelId(choice.id), number, outcome.refusal.holder),
      nowMs,
      boundaryMs,
    );
  }
  return current;
}

// One edit through the core's edits. A refusal leaves the lineup as it was: the choice is skipped, never forced.
function viaEdit(
  lineup: Lineup,
  edit: ChannelEdit,
  nowMs: bigint,
  boundaryMs: bigint,
): Lineup {
  const outcome: EditOutcome = LineupEdits.apply(
    lineup,
    edit,
    nowMs,
    boundaryMs,
  );
  return outcome.kind === "applied" ? outcome.lineup : lineup;
}

function channelOf(lineup: Lineup, id: string): LineupChannel | null {
  return lineup.channels.find((c) => c.id.value === id) ?? null;
}

// The choices in ID order (code units, not a locale's), which is how they are stored and applied.
function byId(choices: ViewerChoices): ViewerChoice[] {
  return [...choices].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
