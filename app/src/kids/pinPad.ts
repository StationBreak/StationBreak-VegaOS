// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { KidsCap } from "@stationbreak/core";

// The Family Mode PIN pad's state and keys (the Fire's `KidsPin.kt` and `KidsPinAnswer.kt` at 07fbfd66), apart from React so it can be tested
// without a renderer. The state is a value and the focus on the pad is part of it. No React or Vega imports, no logging: a PIN is the
// viewer's own and appears in this file only as the digits typed for the step in hand. `PinEntry` has no `toString` of its digits, and a
// request to the lock holds a PIN only in a `SecretPin` that prints and serialises as a word.

/** How many digits a PIN has. */
export const PIN_LENGTH = 4;

/** What the pad is for: the first PIN (which turns Family Mode on), turning it off, changing the PIN, or changing the cap while it is on. */
export type PinPurpose = "set" | "turnOff" | "change" | "cap";

/**
 * What the pad asks for now: the PIN as it is, a new one, or the new one again. `turnOn` is after a first PIN was SAVED but Family Mode would
 * not turn on: the pad never goes back to asking for a PIN (the PIN is the stored one); OK tries to turn it on alone.
 */
export type PinStage = "current" | "new" | "confirm" | "turnOn";

/** A key of the pad: a digit, Delete, or Forgot PIN? (the reset by a server administrator, `pinRecovery.ts`). */
export type PadKey =
  | "1"
  | "2"
  | "3"
  | "4"
  | "5"
  | "6"
  | "7"
  | "8"
  | "9"
  | "0"
  | "delete"
  | "forgot";

/** The pad's rows: two of five digits, then Delete across the foot. */
export const PAD_ROWS: readonly (readonly PadKey[])[] = [
  ["1", "2", "3", "4", "5"],
  ["6", "7", "8", "9", "0"],
  ["delete"],
];

/** The pad's rows with Forgot PIN? as a last row of its own, while the PIN as it is is asked for (Fire `padRows`). */
const FORGETTABLE_ROWS: readonly (readonly PadKey[])[] = [
  ...PAD_ROWS,
  ["forgot"],
];

/** Whether the pad has the Forgot PIN? key: while it asks for the PIN as it is (not the first PIN, not a new one). Fire `forgettable`. */
export const isForgettable = (entry: {
  readonly purpose: PinPurpose;
  readonly stage: PinStage;
}): boolean => entry.purpose !== "set" && entry.stage === "current";

/** The rows the pad draws: Forgot PIN? is the last row only while `forgettable`. */
export const padRows = (
  forgettable: boolean,
): readonly (readonly PadKey[])[] =>
  forgettable ? FORGETTABLE_ROWS : PAD_ROWS;

/** The column Up from the one-key foot goes to: the middle of the row above. */
const FROM_FOOT_COLUMN = 2;

export type Direction = "up" | "down" | "left" | "right";

/** Where `direction` takes the focus from `key`: the neighbour, or `key` at an edge. */
export function movedFocus(
  key: PadKey,
  direction: Direction,
  forgettable = false,
): PadKey {
  const rows = padRows(forgettable);
  const row = rows.findIndex((r) => r.includes(key));
  if (row < 0) return key;
  const column = rows[row].indexOf(key);
  switch (direction) {
    case "left":
      return rows[row][column - 1] ?? key;
    case "right":
      return rows[row][column + 1] ?? key;
    case "up": {
      if (row === 0) return key;
      const above = rows[row - 1];
      const at = rows[row].length === 1 ? FROM_FOOT_COLUMN : column;
      return above[Math.min(at, above.length - 1)];
    }
    case "down": {
      const below = rows[row + 1];
      return below === undefined
        ? key
        : below[Math.min(column, below.length - 1)];
    }
  }
}

/** What the pad says after an answer; the screen gives it its words (`noticeText`). */
export type PinNotice =
  | { readonly kind: "mismatch" }
  | { readonly kind: "wrong"; readonly triesLeft: number }
  | { readonly kind: "lockedOut"; readonly remainingMs: number }
  | { readonly kind: "failed" }
  /** The first PIN is saved, but Family Mode did not turn on. */
  | { readonly kind: "savedNotOn" };

/** A PIN on its way to the lock: it prints and serialises as a word, never its digits. */
export class SecretPin {
  constructor(private readonly digits: string) {}
  /** The digits, for the lock call and nothing else. */
  forLock(): string {
    return this.digits;
  }
  toString(): string {
    return "PIN";
  }
  toJSON(): string {
    return "PIN";
  }
}

/** What the pad asks the lock to do once its digits are in (the Fire's `PinSubmit`). */
export type PinSubmit =
  | { readonly kind: "setFirst"; readonly pin: SecretPin }
  | { readonly kind: "turnOff"; readonly pin: SecretPin }
  | { readonly kind: "checkOld"; readonly pin: SecretPin }
  | {
      readonly kind: "changeTo";
      readonly old: SecretPin;
      readonly next: SecretPin;
    }
  | { readonly kind: "setCap"; readonly cap: KidsCap; readonly pin: SecretPin }
  /** Turn Family Mode on with the PIN already saved (after a first PIN that was saved but did not turn it on). */
  | { readonly kind: "enableOnly" };

/**
 * The pad as it stands: its purpose and stage, the digits typed so far for this step, the key under the D-pad, the last answer's notice and
 * whether an answer is awaited. `old` and `candidate` hold the PINs of earlier steps until the whole is done. They live only here, and the
 * pad is dropped (`null`) the moment it is done or cancelled.
 */
export interface PinEntry {
  readonly purpose: PinPurpose;
  readonly stage: PinStage;
  readonly digits: string;
  readonly focus: PadKey;
  readonly notice: PinNotice | null;
  readonly busy: boolean;
  readonly old: string;
  readonly candidate: string;
  /** The cap a `cap` pad asks for. */
  readonly cap: KidsCap | null;
}

/** The pad for `purpose`, at its first step; `cap` is the cap a `cap` pad asks for. */
export function startPin(purpose: PinPurpose, cap: KidsCap | null): PinEntry {
  return {
    purpose,
    stage: purpose === "set" ? "new" : "current",
    digits: "",
    focus: "5",
    notice: null,
    busy: false,
    old: "",
    candidate: "",
    cap: purpose === "cap" ? cap : null,
  };
}

/** Whether the lock refuses PINs for now. */
export const isLocked = (entry: PinEntry): boolean =>
  entry.notice?.kind === "lockedOut";

/** What a key did: the pad after it (`null`: closed), and what to ask the lock, when a step is done. */
export interface PinStep {
  readonly entry: PinEntry | null;
  readonly submit?: PinSubmit;
  /** OK was pressed on Forgot PIN?: the pad gives way to the reset (`pinRecovery.ts`). */
  readonly forgot?: true;
}

// What the PIN as it is, once typed, is asked for: to turn off, to change the cap, or to check before a new PIN.
function currentAsk(entry: PinEntry, digits: string): PinSubmit {
  const pin = new SecretPin(digits);
  if (entry.purpose === "turnOff") return { kind: "turnOff", pin };
  if (entry.purpose === "cap" && entry.cap !== null) {
    return { kind: "setCap", cap: entry.cap, pin };
  }
  return { kind: "checkOld", pin };
}

// A step's four digits are in: on to the next step, or ask for the answer, or start the new PIN over.
function finished(entry: PinEntry): PinStep {
  const digits = entry.digits;
  switch (entry.stage) {
    case "turnOn":
      // Takes no digits (`typeDigit` stops them); here for the exhaustive switch.
      return { entry };
    case "current":
      return {
        entry: { ...entry, busy: true },
        submit: currentAsk(entry, digits),
      };
    case "new":
      return {
        entry: { ...entry, stage: "confirm", candidate: digits, digits: "" },
      };
    case "confirm": {
      if (digits !== entry.candidate) {
        return {
          entry: {
            ...entry,
            stage: "new",
            digits: "",
            candidate: "",
            notice: { kind: "mismatch" },
          },
        };
      }
      const next = new SecretPin(digits);
      return {
        entry: { ...entry, busy: true },
        submit:
          entry.purpose === "set"
            ? { kind: "setFirst", pin: next }
            : { kind: "changeTo", old: new SecretPin(entry.old), next },
      };
    }
  }
}

/** A digit typed (0 to 9). The last digit of a step finishes it. Nothing while an answer is awaited or the lock refuses PINs. */
export function typeDigit(entry: PinEntry, digit: number): PinStep {
  if (
    entry.stage === "turnOn" ||
    !Number.isInteger(digit) ||
    digit < 0 ||
    digit > 9 ||
    entry.busy ||
    isLocked(entry) ||
    entry.digits.length >= PIN_LENGTH
  ) {
    return { entry };
  }
  const typed = {
    ...entry,
    digits: entry.digits + String(digit),
    notice: null,
  };
  return typed.digits.length < PIN_LENGTH ? { entry: typed } : finished(typed);
}

/** Delete: one digit back. Nothing while an answer is awaited or the lock refuses PINs. */
export function deleteDigit(entry: PinEntry): PinStep {
  if (entry.busy || isLocked(entry) || entry.stage === "turnOn") {
    return { entry };
  }
  return { entry: { ...entry, digits: entry.digits.slice(0, -1) } };
}

/** A key of the pad's D-pad or OK: the focus moves, or the key under it is pressed. */
export function padKey(entry: PinEntry, key: Direction | "select"): PinStep {
  if (key !== "select") {
    return {
      entry: {
        ...entry,
        focus: movedFocus(entry.focus, key, isForgettable(entry)),
      },
    };
  }
  // After a first PIN was saved and Family Mode would not turn on, OK tries to turn it on (nothing else is asked).
  if (entry.stage === "turnOn") {
    return entry.busy
      ? { entry }
      : { entry: { ...entry, busy: true }, submit: { kind: "enableOnly" } };
  }
  // Forgot PIN? works while the lock refuses PINs, and not while an answer is awaited.
  if (entry.focus === "forgot") {
    return entry.busy || !isForgettable(entry)
      ? { entry }
      : { entry, forgot: true };
  }
  return entry.focus === "delete"
    ? deleteDigit(entry)
    : typeDigit(entry, Number(entry.focus));
}

/** What the lock answered, in the pad's own terms. Every answer that is not `ok` is a failure: nothing here ever reads one as success. */
export type PadAnswer =
  | { readonly kind: "ok" }
  | { readonly kind: "wrong"; readonly triesLeft: number }
  | { readonly kind: "lockedOut"; readonly remainingMs: number }
  | { readonly kind: "failed" }
  /** A first PIN was set, but Family Mode would not turn on with it: the PIN is saved, so no other is asked for. */
  | { readonly kind: "savedNotOn" };

function noticeOf(answer: Exclude<PadAnswer, { kind: "ok" }>): PinNotice {
  switch (answer.kind) {
    case "savedNotOn":
      return { kind: "savedNotOn" };
    case "wrong":
      return { kind: "wrong", triesLeft: answer.triesLeft };
    case "lockedOut":
      return { kind: "lockedOut", remainingMs: answer.remainingMs };
    case "failed":
      return { kind: "failed" };
    default: {
      const never: never = answer;
      return never;
    }
  }
}

// The same job again after an answer that was not ok: the digits are cleared, and a new PIN starts over.
function retried(entry: PinEntry, notice: PinNotice): PinEntry {
  const back: PinStage =
    entry.stage !== "confirm"
      ? entry.stage
      : entry.purpose === "change"
        ? "current"
        : "new";
  return {
    ...entry,
    stage: back,
    digits: "",
    notice,
    busy: false,
    old: "",
    candidate: "",
  };
}

/**
 * The answer to what the pad asked for: done (`null`, the pad closes, and the lock's own state shows the rest), on to the new PIN after the
 * old one was right, or the pad again with what went wrong said. Ignored (the pad as it was) when no answer is awaited.
 */
export function answered(entry: PinEntry, answer: PadAnswer): PinEntry | null {
  if (!entry.busy) return entry;
  // Turning on alone failed again (whatever the word): still the turn-on step, with its own notice, never "could not check the PIN".
  if (entry.stage === "turnOn") {
    return answer.kind === "ok"
      ? null
      : { ...entry, busy: false, notice: { kind: "savedNotOn" } };
  }
  // Only a first PIN has a "saved but not on" step; for any other job the same answer is a plain failure (never a success).
  if (answer.kind === "savedNotOn" && entry.purpose !== "set") {
    return retried(entry, { kind: "failed" });
  }
  if (answer.kind === "savedNotOn") {
    // The PIN is the stored one now: never back to asking for a new PIN (a retry would find it `alreadySet`).
    return {
      ...entry,
      stage: "turnOn",
      digits: "",
      candidate: "",
      old: "",
      busy: false,
      notice: { kind: "savedNotOn" },
    };
  }
  if (answer.kind !== "ok") return retried(entry, noticeOf(answer));
  if (entry.purpose === "change" && entry.stage === "current") {
    return {
      ...entry,
      // Forgot PIN? is only on the pad that asks for the PIN as it is: the focus goes to the middle of the pad.
      focus: entry.focus === "forgot" ? "5" : entry.focus,
      stage: "new",
      old: entry.digits,
      digits: "",
      busy: false,
      notice: null,
    };
  }
  return null;
}

/** The lockout has passed: the pad takes PINs again. */
export function unlocked(entry: PinEntry): PinEntry {
  return isLocked(entry) ? { ...entry, notice: null } : entry;
}

/** Fire `guide_pin_title_*`. */
export const PIN_TITLES: Readonly<Record<PinPurpose, string>> = {
  set: "Set a PIN",
  turnOff: "Turn off Family Mode",
  change: "Change PIN",
  cap: "Change the Family Mode cap",
};

/** Fire `guide_pin_prompt_*`. */
export const PIN_PROMPTS: Readonly<Record<PinStage, string>> = {
  current: "Enter your PIN",
  new: "Choose a 4-digit PIN",
  confirm: "Enter it again to confirm",
  // DRAFT copy for Phil (no Fire equivalent): after the first PIN was saved and Family Mode would not turn on.
  turnOn: "Your PIN is saved.",
};

const plural = (n: number, one: string, other: string) =>
  `${n} ${n === 1 ? one : other}`;

/** Fire `guide_pin_mismatch`, `guide_pin_wrong`, `guide_pin_locked` and `guide_pin_locked_seconds`, `guide_pin_failed`. */
export function noticeText(notice: PinNotice): string {
  switch (notice.kind) {
    case "mismatch":
      return "The PINs did not match. Try again.";
    case "wrong":
      return `Wrong PIN. ${plural(notice.triesLeft, "try left", "tries left")}.`;
    case "lockedOut": {
      // A lockout under a minute says seconds; rounding 30 s up to "1 minute" was wrong (Fire).
      if (notice.remainingMs < 60_000) {
        const seconds = Math.max(1, Math.ceil(notice.remainingMs / 1000));
        return `Too many wrong PINs. Try again in ${plural(seconds, "second", "seconds")}.`;
      }
      const minutes = Math.ceil(notice.remainingMs / 60_000);
      return `Too many wrong PINs. Try again in ${plural(minutes, "minute", "minutes")}.`;
    }
    case "failed":
      return "Could not check the PIN. Try again.";
    // DRAFT copy for Phil (no Fire equivalent).
    case "savedNotOn":
      return "Could not turn on Family Mode. Press OK to try again.";
    default: {
      const never: never = notice;
      return never;
    }
  }
}

/** The key under the D-pad as it is read out: a digit, or Delete. */
export const keyName = (key: PadKey): string =>
  key === "delete" ? "Delete" : key === "forgot" ? FORGOT_LABEL : key;

/** Fire `guide_pin_forgot`. */
export const FORGOT_LABEL = "Forgot PIN?";

/**
 * What a screen reader hears for the whole pad (the Fire's `GuideKidsPin`: one polite live region on the sheet's root), in this order:
 * the last answer's notice (it has no digits), then what the pad is for (the visible title, only while no digit is typed and no notice is up; the
 * Fire's description has no title, so this is a Vega improvement), what is asked for (the cap line, then the prompt) only while no digit is typed, the key under
 * the D-pad, and how many digits are typed. NEVER which digits: the dots and the prompt are hidden from the reader, and the key is left out
 * (`withKey` false) right after a digit was typed, because with the D-pad OK leaves the focus on the key it just typed and saying that key
 * would read the PIN out into the room. (The Fire's description does say the key then; this is the safer reading, a reversible default.)
 * After a first PIN was saved but did not turn on, it is only the notice (which already says to press OK to try again) and the prompt: no key, no count.
 */
export function spokenOf(
  entry: PinEntry,
  capLine: string | null,
  withKey = true,
): string {
  const notice = entry.notice === null ? null : noticeText(entry.notice);
  const parts =
    entry.stage === "turnOn"
      ? [notice, PIN_PROMPTS.turnOn]
      : [
          notice,
          // What the pad is for, said first: only while no digit is typed and no answer is up (the same moment the prompt is said).
          entry.digits.length === 0 && notice === null
            ? PIN_TITLES[entry.purpose]
            : null,
          entry.digits.length === 0
            ? [capLine, PIN_PROMPTS[entry.stage]]
                .filter((p) => p !== null)
                .join(" ")
            : null,
          withKey ? keyName(entry.focus) : null,
          `${entry.digits.length} of ${PIN_LENGTH} digits`,
        ];
  // Joined with a full stop, unless a part already ends in one.
  return parts
    .filter((p): p is string => p !== null && p !== "")
    .reduce((said, part) =>
      said.endsWith(".") ? `${said} ${part}` : `${said}. ${part}`,
    );
}
