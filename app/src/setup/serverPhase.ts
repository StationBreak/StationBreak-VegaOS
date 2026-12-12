// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { MediaServerError } from "@stationbreak/core";
import type { CleartextPending, ProbeOutcome } from "../session";
import { copyFor, blankCopy, type ErrorCopy } from "./errorCopy";
import { SERVER_TEXT } from "./setupText";

// Where the server step is (the Fire app's `ServerPhase`), apart from React so it is tested without a renderer. There is never a
// password or token here: the Test sends none. Fire's `NotTrusted` and `TrustRequired` have no Vega counterpart (no certificate
// pinning on the stick: docs/design/signin-vs-fire.md), so a certificate error is a `Failed` with Edit address only.

/** A server that answered a Test. */
export interface FoundServer {
  readonly name: string;
  readonly version: string;
  /** Plain http reached by falling back from https: the dialog's own wording. */
  readonly byFallback: boolean;
  /** Present when going on needs the viewer's yes to an unencrypted connection. */
  readonly cleartext?: CleartextPending;
}

export type ServerPhase =
  | { readonly kind: "Idle" }
  /** The probe is running. The screen shows this at once and offers Cancel. */
  | { readonly kind: "Testing" }
  /** The address cannot be used; for a blank field no request was sent. */
  | { readonly kind: "InvalidInput"; readonly copy: ErrorCopy }
  /** A problem the panel explains, with its next step. */
  | {
      readonly kind: "Failed";
      readonly error: MediaServerError;
      readonly copy: ErrorCopy;
    }
  /** Plain http that needs the viewer's yes first. */
  | { readonly kind: "ConfirmCleartext"; readonly found: FoundServer }
  /** `acknowledged`: the viewer said yes to an unencrypted connection; the panel keeps saying so. */
  | {
      readonly kind: "Connected";
      readonly found: FoundServer;
      readonly acknowledged: boolean;
    };

/** What the Test answered becomes (Fire `phaseFor`). */
export function phaseForProbe(outcome: ProbeOutcome): ServerPhase {
  if (outcome.ok) {
    const found: FoundServer = {
      name: outcome.name,
      version: outcome.version,
      byFallback: outcome.byFallback,
      cleartext: outcome.cleartext,
    };
    return outcome.cleartext !== undefined
      ? { kind: "ConfirmCleartext", found }
      : { kind: "Connected", found, acknowledged: false };
  }
  const copy = copyFor(outcome.error);
  return outcome.error.kind === "InvalidAddress"
    ? { kind: "InvalidInput", copy }
    : { kind: "Failed", error: outcome.error, copy };
}

/** A blank field: nothing is sent, so this is no server error and has its own words. */
export const BLANK_ADDRESS: ServerPhase = {
  kind: "InvalidInput",
  copy: blankCopy(SERVER_TEXT.blank),
};

/**
 * The server's own name for the screen: untrusted text, so whitespace is collapsed and it is cut short (the libraries screen does the
 * same). A blank name reads as "your server".
 */
export function displayName(name: string): string {
  const flat = name.replace(/\s+/g, " ").trim();
  if (flat === "") return "your server";
  return flat.length > 60 ? `${flat.slice(0, 59)}…` : flat;
}
