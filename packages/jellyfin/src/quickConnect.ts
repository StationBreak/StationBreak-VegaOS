// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  checkCleartext,
  type CleartextAcknowledgement,
  type MediaServerError,
  type QuickConnectSecret,
  type QuickConnectState,
  type ResolvedServer,
  type ServerAddress,
  type ServerResult,
} from "@stationbreak/core";

import { getEndpoint, postEndpoint, type ApiClient } from "./apiClient";
import type { Authenticator } from "./authenticator";
import { decodeInitiated, decodePoll, quickConnectBody } from "./wire";

/** One poll every `intervalMs` until `totalMs` has passed (S0.3.2). */
export interface QuickConnectLimits {
  readonly intervalMs: number;
  readonly totalMs: number;
}

export const DEFAULT_QUICK_CONNECT_LIMITS: QuickConnectLimits = {
  intervalMs: 5_000,
  totalMs: 300_000,
};

/** The clock and the wait, so a test can run five minutes in no time. */
export interface QuickConnectClock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

const REAL_CLOCK: QuickConnectClock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

function isRefusal(error: MediaServerError): boolean {
  return error.kind === "HttpUnauthorized" || error.kind === "HttpForbidden";
}

function failed(error: MediaServerError): QuickConnectState {
  return { kind: "Failed", error };
}

/**
 * The Quick Connect sign-in, a port of `QuickConnectFlow.kt`: checks the server has it on, asks for a code, polls until
 * approval, expiry or the client limit, then spends the secret on `Users/AuthenticateWithQuickConnect`. The secret
 * lives in this function's locals: it is in no emitted state, error or log. The one place it travels in a URL is the
 * poll's `secret` query, as the Jellyfin API requires; it is single-use and short-lived.
 *
 * Stopping the iteration stops the flow and sends nothing more.
 */
export async function* runQuickConnect(
  authenticator: Authenticator,
  api: ApiClient,
  address: ServerAddress,
  acknowledgement: CleartextAcknowledgement | null,
  limits: QuickConnectLimits = DEFAULT_QUICK_CONNECT_LIMITS,
  clock: QuickConnectClock = REAL_CLOCK,
): AsyncGenerator<QuickConnectState, void, undefined> {
  const reached = await authenticator.reach(address, acknowledgement);
  if (reached.kind === "failure") {
    yield failed(reached.error);
    return;
  }
  const resolved = reached.value;
  // The probe may have adopted a redirect: the secret goes only where the gate also allows.
  if (checkCleartext(resolved.address, acknowledgement) !== null) {
    yield failed({ kind: "CleartextNotConfirmed", causes: [] });
    return;
  }

  const issued = await issue(api, resolved);
  if (issued.kind === "failure") {
    yield failed(issued.error);
    return;
  }
  yield { kind: "CodeIssued", code: issued.value.code };

  const polls = Math.floor(limits.totalMs / limits.intervalMs);
  const deadline = clock.now() + limits.totalMs;
  let waiting = false;
  for (let left = polls; left > 0 && clock.now() < deadline; left--) {
    await clock.sleep(limits.intervalMs);
    const step = await pollOnce(
      authenticator,
      api,
      resolved,
      acknowledgement,
      issued.value.secret,
    );
    if (step !== null) {
      yield step;
      return;
    }
    if (!waiting) {
      waiting = true;
      yield { kind: "Waiting" };
    }
  }
  yield { kind: "Expired" };
}

async function issue(
  api: ApiClient,
  resolved: ResolvedServer,
): Promise<ServerResult<{ secret: QuickConnectSecret; code: string }>> {
  const enabled = await api.sendUnbound(
    resolved.address,
    getEndpoint("QuickConnect/Enabled"),
  );
  if (enabled.kind === "failure") return enabled;
  if (enabled.value.trim() !== "true") {
    return {
      kind: "failure",
      error: { kind: "QuickConnectDisabled", causes: [] },
    };
  }
  // A server with Quick Connect off may refuse the request instead of answering `false` to the check.
  const answer = await api.sendUnbound(
    resolved.address,
    postEndpoint("QuickConnect/Initiate"),
  );
  if (answer.kind === "failure") {
    return isRefusal(answer.error)
      ? { kind: "failure", error: { kind: "QuickConnectDisabled", causes: [] } }
      : answer;
  }
  return decodeInitiated(answer.value);
}

/** The terminal state when this poll ended the flow, or null to keep waiting. */
async function pollOnce(
  authenticator: Authenticator,
  api: ApiClient,
  resolved: ResolvedServer,
  acknowledgement: CleartextAcknowledgement | null,
  secret: QuickConnectSecret,
): Promise<QuickConnectState | null> {
  const answer = await api.sendUnbound(
    resolved.address,
    getEndpoint("QuickConnect/Connect", [["secret", secret.reveal()]]),
  );
  if (answer.kind === "failure") {
    // The server forgetting the code is expiry; a refusal is the user (or the server) saying no.
    if (answer.error.kind === "NotFound") return { kind: "Expired" };
    return isRefusal(answer.error) ? { kind: "Denied" } : failed(answer.error);
  }
  const state = decodePoll(answer.value);
  if (state.kind === "failure") return failed(state.error);
  if (!state.value) return null;

  const finished = await api.sendUnbound(
    resolved.address,
    postEndpoint(
      "Users/AuthenticateWithQuickConnect",
      quickConnectBody(secret),
    ),
  );
  if (finished.kind === "failure") return failed(finished.error);
  const session = authenticator.sessionFrom(
    finished.value,
    resolved,
    acknowledgement,
  );
  return session.kind === "ok"
    ? { kind: "SignedIn", session: session.value }
    : failed(session.error);
}
