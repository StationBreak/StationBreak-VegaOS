// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { backHint, okHint, type KeyHintPair } from "../layout/keyHints";
import type { PinRecovery } from "./pinRecovery";

// What the reset of a forgotten PIN says and what its keys do (Fire `GuideKidsPinReset.kt` and `strings.xml` guide_reset_* at v1.0.0), apart
// from React so it can be tested without a renderer. Only the code and the words are here: no token, address or PIN.

/** Fire `guide_reset_title`. */
export const RESET_TITLE = "Reset the PIN";
/** Fire `guide_reset_steps`. */
export const RESET_STEPS =
  "On a phone or computer, open Jellyfin signed in as an administrator. Go to Quick Connect and enter this code.";

/** The recovery as the screen holds it: null while the request is being made. */
export type ResetState = PinRecovery | null;

/** Whether the request has ended (every state but waiting for a code or for approval). */
export const isFinished = (state: ResetState): boolean =>
  state !== null && state.kind !== "Code";

/** The status line for what the recovery last said (Fire `statusOf`): plain words for each end, and what OK does after one that failed. */
export function statusText(state: ResetState): string {
  if (state === null) return "Getting a code…";
  switch (state.kind) {
    case "Code":
      return "Waiting for an administrator to approve.";
    case "Done":
      return "Done. The PIN is cleared and Family Mode is off.";
    case "NoServer":
      return "This TV is not signed in to a server.";
    case "NotAdministrator":
      return "That user is not an administrator. Nothing changed. Press OK for a new code.";
    case "Expired":
      return "The code ran out. Press OK for a new one.";
    case "Denied":
      return "The server refused the code. Press OK for a new one.";
    case "Disabled":
      return "Quick Connect is off on the server. An administrator can turn it on in the server's dashboard. Then press OK.";
    case "Unreachable":
      return "Could not reach the server. Press OK to try again.";
    case "Unavailable":
      return "Could not clear the PIN. Nothing changed. Press OK to try again.";
  }
}

/** The code with a space between its digits, so a screen reader does not say it as one number (Fire `guide_reset_code_spoken`). */
export function spokenReset(state: ResetState): string {
  const status = statusText(state);
  return state?.kind === "Code"
    ? `Code ${[...state.code].join(" ")}. ${status}`
    : status;
}

/** What the keys do: Back cancels while the request runs and closes once it is done; OK, once it has ended, closes after it worked and asks for a new code after it did not. */
export function resetHint(state: ResetState): KeyHintPair[] {
  const done = state?.kind === "Done";
  const back = backHint(done ? "Close" : "Cancel");
  if (!isFinished(state)) return [back];
  return [okHint(done ? "Close" : "New code"), back];
}

/** What a key does on the reset: OK after an end closes (done) or asks again (any failure), Back always closes; the rest does nothing. */
export type ResetKeyStep = "close" | "again" | "none";

export function resetKey(
  state: ResetState,
  key: "select" | "back",
): ResetKeyStep {
  if (key === "back") return "close";
  if (!isFinished(state)) return "none";
  return state?.kind === "Done" ? "close" : "again";
}
