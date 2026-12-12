import { isStorableAddress } from "@stationbreak/core";
import type { CleartextPending } from "../session/sessionService";

// What the sign-in step says about the viewer's yes to an unencrypted connection, apart from React so it can be tested without a renderer.

/** Said under the plain-http notice when the sign-in it asks for will not be stored (the session store refuses it). */
export const NOT_KEPT =
  "This sign-in is not kept: you will sign in again each time the app starts.";

/**
 * The line for a yes, or null when that address would be stored. It asks the same predicate the session store uses
 * (`isStorableAddress`), so it can never say "not kept" for an address that is kept.
 */
export function notKeptLine(yes: CleartextPending | undefined): string | null {
  return yes !== undefined && !isStorableAddress(yes.address) ? NOT_KEPT : null;
}
