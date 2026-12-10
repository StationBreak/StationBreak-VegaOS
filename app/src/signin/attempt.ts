import { isStorableAddress } from "@stationbreak/core";
import { errorText } from "../session/errorText";
import type {
  CleartextPending,
  SignInOutcome,
} from "../session/sessionService";

// The screen's decisions about one password attempt, apart from React so they can be tested without a renderer: what a
// plain-http yes is bound to, what the screen keeps once an attempt ends, and when the password is dropped.

/** A yes that is pending for the address text it was asked about, with the resolved address it is for. */
export interface PendingYes {
  readonly typed: string;
  readonly cleartext: CleartextPending;
}

/** What to send as the user's yes with an attempt for `typed`: only a yes that was asked about exactly that text. */
export function confirmationToSend(
  typed: string,
  pending: PendingYes | null,
): CleartextPending | undefined {
  return pending !== null && pending.typed === typed
    ? pending.cleartext
    : undefined;
}

/** What the screen holds after an attempt ends. The password is never part of it: the screen drops it every time. */
export interface Settled {
  readonly error: string;
  /** Set only when the answer asks for a yes, for the text still in the address field. */
  readonly pending: PendingYes | null;
}

/**
 * What the screen keeps after an attempt for `typed` ended with `outcome` (`null` when the call threw), when the address
 * field now holds `current`. The password is dropped on every outcome, a pending yes included: it is the JS string in
 * component state, which cannot be zeroed, so the best that can be done is to not keep it longer than needed, and the
 * user types it again together with the yes. A reply that arrives for text that was since edited arms nothing.
 */
export function settle(
  typed: string,
  current: string,
  outcome: SignInOutcome | null,
): Settled {
  if (outcome === null) {
    return {
      error: errorText({ kind: "Unknown", causes: [] }),
      pending: null,
    };
  }
  if (outcome.ok) return { error: "", pending: null };
  const pending =
    outcome.cleartext !== undefined && typed === current
      ? { typed, cleartext: outcome.cleartext }
      : null;
  return { error: outcome.message, pending };
}

/** Said under the plain-http question when the sign-in it asks for will not be stored (the session store refuses it). */
export const NOT_KEPT =
  "This sign-in is not kept: you will sign in again each time the app starts.";

/**
 * The line for a pending yes, or null when that address would be stored. It asks the same predicate the session store
 * uses (`isStorableAddress`), so it can never say "not kept" for an address that is kept. It goes by the address awaiting
 * the yes, so it can only over-warn if the retry lands on a kept address.
 */
export function notKeptLine(yes: CleartextPending | undefined): string | null {
  return yes !== undefined && !isStorableAddress(yes.address) ? NOT_KEPT : null;
}

/** Fixed text for a press of the yes button with no password typed. */
export const PASSWORD_AGAIN = "Enter your password again to go on.";

/** True when a yes is waiting and the password, which was dropped, has not been typed again: nothing is sent. */
export function needsPasswordAgain(
  yes: CleartextPending | undefined,
  password: string,
): boolean {
  return yes !== undefined && password === "";
}

/**
 * Whether the username and password fields (and their Sign in button) are on the screen. Quick Connect is the primary way
 * in on Vega, where there is no on-screen keyboard, so the typed form stays folded away until the viewer asks for it
 * ("Use username and password"), and opens by itself when Quick Connect cannot be the way: not offered for this address,
 * or switched off on the server. Never shown when the client does not allow a password sign-in for the address.
 */
export function passwordFormShown(input: {
  readonly passwordAvailable: boolean;
  readonly quickConnectAvailable: boolean;
  readonly asked: boolean;
  readonly quickConnectDisabled: boolean;
}): boolean {
  return (
    input.passwordAvailable &&
    (input.asked || !input.quickConnectAvailable || input.quickConnectDisabled)
  );
}
