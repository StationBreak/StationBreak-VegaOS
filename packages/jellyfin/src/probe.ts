// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  checkCleartext,
  copyServerAddress,
  failure,
  ok,
  resolvedServer,
  serverAddressBaseUrl,
  type CleartextAcknowledgement,
  type MediaServerError,
  type ResolvedServer,
  type ServerAddress,
  type ServerResult,
} from "@stationbreak/core";

import { candidateAt, candidateExplicit, parseAddress } from "./addressParser";
import { fromStatus, mapTransportFailure } from "./errorMapper";
import { checkProbeBody, PROBE_MAX_BODY_BYTES } from "./probeChecks";
import { decideRedirect, MAX_REDIRECTS } from "./redirectPolicy";
import type { RawTransport } from "./rawTransport";

/** `GET {base}/System/Info/Public`: asks an address who it is, with no credentials of any kind. */
export const PROBE_ENDPOINT = "System/Info/Public";

const DEFAULT_TIMEOUT_MS = 10_000;
const ACCEPT_JSON = "application/json";
const HTTP_OK = 200;
const HTTP_NOT_FOUND = 404;
const REDIRECT_MIN = 300;
const REDIRECT_MAX = 399;

/** What one probe call can come back with, before the redirect policy has had its say. */
type Answer =
  | { readonly kind: "body"; readonly text: string }
  | { readonly kind: "redirect"; readonly location: string | null }
  | { readonly kind: "failed"; readonly error: MediaServerError };

/** The media server client's `discover`, `connect` and probe: a port of `ServerProbe.kt` and `SchemeResolver.kt`. */
export interface Probe {
  /** Probes `address` on its own scheme, following only redirects the policy adopts. */
  probe(address: ServerAddress): Promise<ServerResult<ResolvedServer>>;

  /** Turns typed input into a verified server, trying `http` only where the reference allows a fallback. */
  discover(input: string): Promise<ServerResult<ResolvedServer>>;

  /** Probes `address` without ever downgrading it; cleartext that needs confirmation needs `acknowledgement`. */
  connect(
    address: ServerAddress,
    acknowledgement?: CleartextAcknowledgement | null,
  ): Promise<ServerResult<ResolvedServer>>;
}

function notJellyfin(): MediaServerError {
  return { kind: "NotJellyfin", causes: [] };
}

function redirected(): ServerResult<ResolvedServer> {
  return failure({ kind: "Redirected", causes: [] });
}

function notConfirmed(): ServerResult<ResolvedServer> {
  return failure({ kind: "CleartextNotConfirmed", causes: [] });
}

/**
 * A `Location` made absolute. A rooted path (`/…`, but not `//…`) is taken from the current address's scheme, host and
 * port, without its subpath: the policy then judges whether the endpoint below the subpath is the one asked for. An
 * absolute `http`/`https` URL is used as it stands. Anything else (another scheme, a network-path reference) is null.
 */
function absoluteLocation(
  current: ServerAddress,
  location: string,
): string | null {
  if (location.startsWith("/") && !location.startsWith("//")) {
    const origin = copyServerAddress(current, { subpath: "" });
    return `${serverAddressBaseUrl(origin)}${location}`;
  }
  const lower = location.toLowerCase();
  if (lower.startsWith("http://") || lower.startsWith("https://")) {
    return location;
  }
  return null;
}

function fromResponse(answer: {
  readonly status: number;
  readonly location: string | null;
  readonly body: string;
}): Answer {
  const status = answer.status;
  if (status >= REDIRECT_MIN && status <= REDIRECT_MAX) {
    return { kind: "redirect", location: answer.location };
  }
  // The probe asks for a fixed endpoint, so a 404 means "something else is here", not "no such item".
  if (status === HTTP_NOT_FOUND) {
    return { kind: "failed", error: notJellyfin() };
  }
  if (status !== HTTP_OK) {
    return { kind: "failed", error: fromStatus(status) };
  }
  return { kind: "body", text: answer.body };
}

/** One request to `current`: only `Accept`, never an `Authorization` header and no cookie set by the app (the platform's jar may still attach one). */
async function fetchAnswer(
  transport: RawTransport,
  timeoutMs: number,
  current: ServerAddress,
): Promise<Answer> {
  const answer = await transport.send({
    method: "GET",
    url: `${serverAddressBaseUrl(current)}/${PROBE_ENDPOINT}`,
    headers: { Accept: ACCEPT_JSON },
    body: null,
    timeoutMs,
    maxBodyBytes: PROBE_MAX_BODY_BYTES,
  });
  switch (answer.kind) {
    case "failure":
      return { kind: "failed", error: mapTransportFailure(answer.why) };
    case "tooLarge":
      return { kind: "failed", error: notJellyfin() };
    case "response":
      return fromResponse(answer);
  }
}

/**
 * R9 redirect adoption needs the answer's `Location`. A transport that follows redirects itself (see
 * `createFetchTransport`) reports `location: null` on every redirect, so there nothing is ever adopted and a redirect
 * is `Redirected`. That fail-closed behaviour is by design for now: a server behind an http to https redirect fails to connect
 * until it is reached at its https address.
 */
async function follow(
  transport: RawTransport,
  timeoutMs: number,
  original: ServerAddress,
  current: ServerAddress,
  hopsLeft: number,
): Promise<ServerResult<ResolvedServer>> {
  const answer = await fetchAnswer(transport, timeoutMs, current);
  if (answer.kind === "body") {
    const checked = checkProbeBody(answer.text);
    if (checked.kind === "failure") return checked;
    return ok(resolvedServer(current, checked.value));
  }
  if (answer.kind === "failed") return failure(answer.error);

  const target =
    answer.location === null
      ? null
      : absoluteLocation(current, answer.location);
  if (target === null || hopsLeft <= 0) return redirected();
  const decision = decideRedirect(original, target, PROBE_ENDPOINT, current);
  if (decision.kind !== "adopt") return redirected();
  return follow(transport, timeoutMs, original, decision.address, hopsLeft - 1);
}

function probeAddress(
  transport: RawTransport,
  timeoutMs: number,
  address: ServerAddress,
): Promise<ServerResult<ResolvedServer>> {
  return follow(transport, timeoutMs, address, address, MAX_REDIRECTS);
}

/** `http` fell back from `https` only for these three findings: everything else is final (R5, R6). */
function allowsHttpFallback(error: MediaServerError): boolean {
  return (
    error.kind === "ConnectionRefused" ||
    error.kind === "NetworkUnreachable" ||
    error.kind === "NotTls"
  );
}

async function discoverInput(
  transport: RawTransport,
  timeoutMs: number,
  input: string,
): Promise<ServerResult<ResolvedServer>> {
  const parsed = parseAddress(input);
  if (parsed.kind === "failure") return parsed;
  const candidate = parsed.value;
  const explicit = candidateExplicit(candidate);
  if (explicit !== null) return probeAddress(transport, timeoutMs, explicit);

  const secure = await probeAddress(
    transport,
    timeoutMs,
    candidateAt(candidate, "Https"),
  );
  if (secure.kind === "ok") return secure;
  if (!allowsHttpFallback(secure.error)) return secure;
  const insecure = copyServerAddress(candidateAt(candidate, "Http"), {
    viaFallback: true,
  });
  return probeAddress(transport, timeoutMs, insecure);
}

/** Core's cleartext gate, which fails closed on anything that is not a real address or acknowledgement. */
function needsConfirmation(
  address: ServerAddress,
  acknowledgement: CleartextAcknowledgement | null,
): boolean {
  return checkCleartext(address, acknowledgement) !== null;
}

async function connectAddress(
  transport: RawTransport,
  timeoutMs: number,
  address: ServerAddress,
  acknowledgement: CleartextAcknowledgement | null,
): Promise<ServerResult<ResolvedServer>> {
  if (needsConfirmation(address, acknowledgement)) return notConfirmed();
  return probeAddress(transport, timeoutMs, address);
}

/** A probe (and a scheme resolver) over [transport]; `timeoutMs` bounds each request it makes. */
export function createProbe(
  transport: RawTransport,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Probe {
  return {
    probe: (address) => probeAddress(transport, timeoutMs, address),
    discover: (input) => discoverInput(transport, timeoutMs, input),
    connect: (address, acknowledgement = null) =>
      connectAddress(transport, timeoutMs, address, acknowledgement),
  };
}
