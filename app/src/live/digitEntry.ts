// Typing a channel number on the live picture. NOT in the Fire (it has no digit entry: channels change by stepping, by Menu and from
// the guide); a Vega addition, behind `DIGIT_ENTRY`. A pure rule over the channel numbers the lineup has. No React or Vega imports.

/** The kill switch: false ignores digit keys on the picture. */
export const DIGIT_ENTRY = true;

/** How long after the last digit the number typed is taken (when it could still be longer). */
export const DIGIT_COMMIT_MS = 1500;

/** How long "No such channel" stays when the number typed is not a channel. */
export const NO_SUCH_CHANNEL_MS = 1500;

/**
 * A digit key's press this soon after its last press, with no release between, is the remote repeating it; a later one is a fresh press
 * (a release was lost). The window slides with every repeat, so a key held down stays a repeat. It is a timing heuristic: the key event
 * carries no repeat flag or count that is known, and a remote whose first repeat comes later than this after the press would type the
 * digit twice (to be confirmed from the `tv:raw` trace on a stick).
 */
export const DIGIT_REPEAT_WINDOW_MS = 700;

/** The most digits that can be typed: a channel number of 5 or more digits cannot be reached by typing it (the guide and the flips still do). */
const MAX_DIGITS_CAP = 4;

/** What typing a digit comes to. `text` is what was typed, leading zeros included, for the screen. */
export type Typed =
  | { readonly kind: "typing"; readonly text: string }
  | { readonly kind: "tune"; readonly number: number; readonly text: string }
  | { readonly kind: "unknown"; readonly text: string };

/** The most digits a number can have: the length of the longest channel number, at least 1 and at most 4. */
export function maxDigitsOf(numbers: readonly number[]): number {
  let longest = 1;
  for (const n of numbers) longest = Math.max(longest, String(n).length);
  return Math.min(longest, MAX_DIGITS_CAP);
}

/**
 * The digit `digit` typed after `buffer`, against the channel `numbers`:
 * - it tunes at once when the digits are a channel no longer number starts with, or reach the longest number length and are one;
 * - it is unknown at once when no channel number starts with them, or at the longest length when they are not a channel;
 * - otherwise the entry goes on (it waits for another digit, or for the delay: `commitTyped`).
 * A leading zero waits (0 then 5 is channel 5); zeros alone are never a channel.
 */
export function typeDigit(
  buffer: string,
  digit: number,
  numbers: readonly number[],
): Typed {
  const text = buffer + String(digit);
  const max = maxDigitsOf(numbers);
  const value = Number.parseInt(text, 10);
  if (numbers.length === 0) return { kind: "unknown", text };
  if (value === 0) {
    return text.length >= max
      ? { kind: "unknown", text }
      : { kind: "typing", text };
  }
  const exact = numbers.includes(value);
  const prefix = String(value);
  const longer = numbers.some(
    (n) => n !== value && String(n).startsWith(prefix),
  );
  if (text.length >= max) {
    return exact
      ? { kind: "tune", number: value, text }
      : { kind: "unknown", text };
  }
  if (exact && !longer) return { kind: "tune", number: value, text };
  if (!exact && !longer) return { kind: "unknown", text };
  return { kind: "typing", text };
}

/** The delay ended: the number typed is tuned if it is a channel, else unknown; nothing for an empty buffer. */
export function commitTyped(
  buffer: string,
  numbers: readonly number[],
): Typed | null {
  if (buffer === "") return null;
  const value = Number.parseInt(buffer, 10);
  return numbers.includes(value) && value > 0
    ? { kind: "tune", number: value, text: buffer }
    : { kind: "unknown", text: buffer };
}
