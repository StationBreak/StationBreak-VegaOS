// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type {
  MediaServer,
  MediaServerError,
  QuickConnectState,
  Session,
} from "@stationbreak/core";

// The recovery of a forgotten Family Mode PIN (Fire `KidsPinRecovery.kt` at v1.0.0): the PIN is cleared once one of this TV's own server's
// administrators approves a Quick Connect code the TV shows (an approval from a server with another ID changes nothing). Nothing is typed on
// the TV. The request goes to the address this TV is signed in at and nowhere else. The session the approval gives is never kept: it is revoked
// at once, unless the server answered with the TV's own token, which is left alone so the TV is not signed out. No code, token or address is
// logged or kept here beyond the code shown on the screen.

/** The steps of a recovery. Every state but `Code` is the last. */
export type PinRecovery =
  /** The code to approve with Quick Connect in the server's app or web page, signed in as an administrator. */
  | { readonly kind: "Code"; readonly code: string }
  /** An administrator approved: the PIN is cleared and Family Mode is off. */
  | { readonly kind: "Done" }
  /** This TV is not signed in to a server, so there is no administrator to ask. */
  | { readonly kind: "NoServer" }
  /** The code was approved by a user who is not an administrator; nothing changed. */
  | { readonly kind: "NotAdministrator" }
  /** The code ran out before anyone approved it. */
  | { readonly kind: "Expired" }
  /** The server refused the code. */
  | { readonly kind: "Denied" }
  /** Quick Connect is switched off on the server, so the PIN cannot be reset this way. */
  | { readonly kind: "Disabled" }
  /** The server could not be reached or answered something unexpected. */
  | { readonly kind: "Unreachable" }
  /** An administrator approved but the lock's file could not be written, so nothing changed. */
  | { readonly kind: "Unavailable" };

/** What a recovery needs: the TV's session, the server's Quick Connect and revoke, and the lock's reset. */
export interface PinRecoveryDeps {
  current(): Session | null;
  readonly server: Pick<MediaServer, "quickConnect" | "revoke">;
  /** Clears the PIN and turns the lock off (the cap is kept). False when the lock's file could not be written. */
  resetPin(): Promise<boolean>;
}

/** A running recovery: `cancel` stops it at once (nothing more is said). */
export interface PinRecoveryRun {
  cancel(): void;
}

function failedStep(error: MediaServerError): PinRecovery {
  return error.kind === "QuickConnectDisabled"
    ? { kind: "Disabled" }
    : { kind: "Unreachable" };
}

/**
 * Starts a recovery: `onStep` is called in order, the last call is a final state, and none comes after `cancel`. An approval that lands after a
 * cancel is revoked and changes nothing.
 */
export function recoverPin(
  deps: PinRecoveryDeps,
  onStep: (step: PinRecovery) => void,
): PinRecoveryRun {
  let cancelled = false;
  let iterator: AsyncIterator<QuickConnectState> | null = null;
  const emit = (step: PinRecovery): void => {
    if (!cancelled) onStep(step);
  };
  const approved = async (
    approver: Session,
    signedIn: Session,
  ): Promise<PinRecovery> => {
    // The approver's own session is never kept; the TV's own token (the server answered with it) is left alone.
    if (!approver.token.equals(signedIn.token)) {
      await deps.server.revoke(approver).catch(() => undefined);
    }
    if (cancelled) return { kind: "Unavailable" };
    if (approver.server.id.value !== signedIn.server.id.value)
      return { kind: "Unreachable" };
    if (!approver.isAdministrator) return { kind: "NotAdministrator" };
    return (await deps.resetPin().catch(() => false))
      ? { kind: "Done" }
      : { kind: "Unavailable" };
  };
  const run = async (): Promise<void> => {
    // Never call `onStep` before the caller has the run in hand.
    await Promise.resolve();
    const signedIn = deps.current();
    if (signedIn === null) {
      emit({ kind: "NoServer" });
      return;
    }
    const states = deps.server.quickConnect(
      signedIn.address,
      signedIn.acknowledgement,
    );
    iterator = states[Symbol.asyncIterator]();
    for (;;) {
      const next = await iterator.next();
      if (next.done === true) return;
      const state = next.value;
      if (cancelled) {
        // The package handed a session over after the stop: it is signed out and nothing is changed.
        if (
          state.kind === "SignedIn" &&
          !state.session.token.equals(signedIn.token)
        )
          await deps.server.revoke(state.session).catch(() => undefined);
        return;
      }
      switch (state.kind) {
        case "CodeIssued":
          emit({ kind: "Code", code: state.code });
          break;
        case "Waiting":
          break;
        case "SignedIn":
          emit(await approved(state.session, signedIn));
          return;
        case "Expired":
          emit({ kind: "Expired" });
          return;
        case "Denied":
          emit({ kind: "Denied" });
          return;
        case "Failed":
          emit(failedStep(state.error));
          return;
      }
    }
  };
  void run().catch(() => emit({ kind: "Unreachable" }));
  return {
    cancel: () => {
      cancelled = true;
      Promise.resolve(iterator?.return?.(undefined)).catch(() => undefined);
    },
  };
}
