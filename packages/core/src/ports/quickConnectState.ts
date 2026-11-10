// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { MediaServerError } from "./mediaServerError";
import type { Session } from "../model/session";

/**
 * The steps of a Quick Connect sign-in (S0.3.2). The secret that finishes it is never in a state: only the
 * human-readable `code` the user types on another device.
 */
export interface CodeIssued {
  readonly kind: "CodeIssued";
  readonly code: string;
}

export interface Waiting {
  readonly kind: "Waiting";
}

export interface SignedIn {
  readonly kind: "SignedIn";
  readonly session: Session;
}

/** The server stopped waiting, or the client-side limit (5 minutes) ran out. */
export interface Expired {
  readonly kind: "Expired";
}

export interface Denied {
  readonly kind: "Denied";
}

/** The flow couldn't run. `QuickConnectDisabled` tells the UI to offer password sign-in instead. */
export interface Failed {
  readonly kind: "Failed";
  readonly error: MediaServerError;
}

/** The state of a Quick Connect sign-in. */
export type QuickConnectState =
  | CodeIssued
  | Waiting
  | SignedIn
  | Expired
  | Denied
  | Failed;
