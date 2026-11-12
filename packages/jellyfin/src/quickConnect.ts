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

import {
  getEndpoint,
  postEndpoint,
  quickConnectSignInEndpoint,
  type ApiClient,
} from "./apiClient";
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

/** The clock and the wait, so a test can run five minutes in no time. `sleep` ends early when `signal` aborts. */
export interface QuickConnectClock {
  now(): number;
  sleep(ms: number, signal: AbortSignal): Promise<void>;
}

/** Monotonic where the platform has it: a TV that corrects its clock must not stretch or cut the deadline. */
function monotonicNow(): number {
  const perf = (globalThis as { performance?: { now?: () => number } })
    .performance;
  return perf !== undefined && typeof perf.now === "function"
    ? perf.now()
    : Date.now();
}

const REAL_CLOCK: QuickConnectClock = {
  now: monotonicNow,
  sleep: (ms, signal) =>
    new Promise((resolve) => {
      if (signal.aborted) {
        resolve();
        return;
      }
      const done = (): void => {
        clearTimeout(timer);
        signal.removeEventListener("abort", done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      signal.addEventListener("abort", done);
    }),
};

const MIN_INTERVAL_MS = 1;
const MAX_TOTAL_MS = 600_000;

/** Limits that are finite and positive, with the total capped; anything else is the default. */
function sane(limits: QuickConnectLimits): QuickConnectLimits {
  const ok =
    Number.isFinite(limits.intervalMs) &&
    Number.isFinite(limits.totalMs) &&
    limits.intervalMs >= MIN_INTERVAL_MS &&
    limits.totalMs >= limits.intervalMs;
  if (!ok) return DEFAULT_QUICK_CONNECT_LIMITS;
  return {
    intervalMs: limits.intervalMs,
    totalMs: Math.min(limits.totalMs, MAX_TOTAL_MS),
  };
}

/** What a stopped flow returns from a step; the caller sees the abort and ends without emitting it. */
function cancelled<T>(): ServerResult<T> {
  return { kind: "failure", error: { kind: "Unknown", causes: [] } };
}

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
 * Stopping the iteration stops the flow at once, even in the middle of a wait: see [runQuickConnect].
 */
async function* flow(
  authenticator: Authenticator,
  api: ApiClient,
  address: ServerAddress,
  acknowledgement: CleartextAcknowledgement | null,
  rawLimits: QuickConnectLimits,
  clock: QuickConnectClock,
  signal: AbortSignal,
): AsyncGenerator<QuickConnectState, void, undefined> {
  const limits = sane(rawLimits);
  // Before anything is sent: a transport that can't carry the final secret must not start the flow.
  if (!api.signInAllowed(address, "quickConnect")) {
    yield failed({ kind: "TransportUnsafe", causes: [] });
    return;
  }
  const reached = await authenticator.reach(address, acknowledgement);
  if (signal.aborted) return;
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

  const issued = await issue(api, resolved, signal);
  if (signal.aborted) return;
  if (issued.kind === "failure") {
    yield failed(issued.error);
    return;
  }
  yield { kind: "CodeIssued", code: issued.value.code };

  const polls = Math.floor(limits.totalMs / limits.intervalMs);
  const deadline = clock.now() + limits.totalMs;
  let waiting = false;
  for (let left = polls; left > 0 && clock.now() < deadline; left--) {
    await clock.sleep(limits.intervalMs, signal);
    if (signal.aborted) return;
    const step = await pollOnce(
      authenticator,
      api,
      resolved,
      acknowledgement,
      issued.value.secret,
      signal,
    );
    if (signal.aborted) {
      // Cancelled while the sign-in was in flight, and the session exists: nobody is waiting for it, so it must not
      // outlive the cancel. This is the only place that revokes; it is best effort (a failed logout leaves the server
      // session until the device signs in again, as with `revoke`).
      if (step !== null && step.kind === "SignedIn") {
        await authenticator.revoke(step.session);
      }
      return;
    }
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
  signal: AbortSignal,
): Promise<ServerResult<{ secret: QuickConnectSecret; code: string }>> {
  const enabled = await api.sendUnbound(
    resolved.address,
    getEndpoint("QuickConnect/Enabled", [], "none"),
  );
  if (enabled.kind === "failure") return enabled;
  // Cancelled during the check: no request is made on the user's behalf after that.
  if (signal.aborted) return cancelled();
  if (enabled.value.trim() !== "true") {
    return {
      kind: "failure",
      error: { kind: "QuickConnectDisabled", causes: [] },
    };
  }
  // A server with Quick Connect off may refuse the request instead of answering `false` to the check.
  const answer = await api.sendUnbound(
    resolved.address,
    postEndpoint("QuickConnect/Initiate", null, "none"),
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
  signal: AbortSignal,
): Promise<QuickConnectState | null> {
  const answer = await api.sendUnbound(
    resolved.address,
    getEndpoint("QuickConnect/Connect", [["secret", secret.reveal()]], "query"),
  );
  if (answer.kind === "failure") {
    // The server forgetting the code is expiry; a refusal is the user (or the server) saying no.
    if (answer.error.kind === "NotFound") return { kind: "Expired" };
    return isRefusal(answer.error) ? { kind: "Denied" } : failed(answer.error);
  }
  const state = decodePoll(answer.value);
  if (state.kind === "failure") return failed(state.error);
  if (!state.value) return null;
  // Cancelled while the poll was in flight: the secret is not spent.
  if (signal.aborted) return null;

  // The body is a JavaScript string, which can't be wiped (the reference zero-fills its byte array).
  const finished = await api.sendUnbound(
    resolved.address,
    quickConnectSignInEndpoint(quickConnectBody(secret)),
  );
  if (finished.kind === "failure") return failed(finished.error);
  const session = authenticator.sessionFrom(
    finished.value,
    resolved,
    acknowledgement,
  );
  if (session.kind !== "ok") return failed(session.error);
  return { kind: "SignedIn", session: session.value };
}

/**
 * The Quick Connect flow as something a screen can stop. Stopping (`break`, `return()`) takes effect at once, whatever
 * the flow is doing: an async generator alone would only notice at its next `yield`, which for a long wait is minutes
 * away, and the secret would keep being sent and a late approval would still create a session. Here the stop aborts the
 * wait, no poll or sign-in is sent after it, and a sign-in that was already in flight is revoked.
 */
export function runQuickConnect(
  authenticator: Authenticator,
  api: ApiClient,
  address: ServerAddress,
  acknowledgement: CleartextAcknowledgement | null,
  limits: QuickConnectLimits = DEFAULT_QUICK_CONNECT_LIMITS,
  clock: QuickConnectClock = REAL_CLOCK,
): AsyncIterable<QuickConnectState> {
  return {
    [Symbol.asyncIterator](): AsyncIterator<QuickConnectState> {
      const controller = new AbortController();
      const inner = flow(
        authenticator,
        api,
        address,
        acknowledgement,
        limits,
        clock,
        controller.signal,
      );
      const finished: IteratorResult<QuickConnectState> = {
        done: true,
        value: undefined,
      };
      return {
        // A value that arrives after a stop is dropped; a session in it is revoked. A `SignedIn` handed over before the
        // stop belongs to the consumer, who now holds it.
        next: async () => {
          if (controller.signal.aborted) return finished;
          const result = await inner.next();
          if (!controller.signal.aborted) return result;
          if (!result.done && result.value.kind === "SignedIn") {
            await authenticator.revoke(result.value.session);
          }
          return finished;
        },
        return: () => {
          controller.abort();
          // The generator ends by itself at its next check; nothing waits for it.
          void inner.return(undefined).catch(() => undefined);
          return Promise.resolve(finished);
        },
      };
    },
  };
}
