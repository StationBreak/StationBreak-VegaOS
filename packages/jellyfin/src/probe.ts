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
import {
  addressOfFinalUrl,
  decideRedirect,
  MAX_REDIRECTS,
} from "./redirectPolicy";
import { finalUrlReport, type RawTransport } from "./rawTransport";

/** `GET {base}/System/Info/Public`: asks an address who it is, with no credentials of any kind. */
export const PROBE_ENDPOINT = "System/Info/Public";

const DEFAULT_TIMEOUT_MS = 10_000;
const ACCEPT_JSON = "application/json";
const HTTP_OK = 200;
const HTTP_NOT_FOUND = 404;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const SERVER_ERRORS_MIN = 500;
const SERVER_ERRORS_MAX = 599;
const REDIRECT_MIN = 300;
const REDIRECT_MAX = 399;

/** What one probe call can come back with, before the redirect policy has had its say. */
type Answer =
  | {
      readonly kind: "body";
      readonly text: string;
      /** See `RawResponse.finalUrl`: undefined, null (not believed) or the URL the answer came from. */
      readonly finalUrl: string | null | undefined;
    }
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
  readonly finalUrl?: string | null;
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
  return { kind: "body", text: answer.body, finalUrl: answer.finalUrl };
}

/** The statuses an over-size answer is read by (see `fetchAnswer`); anything else past the cap is `NotJellyfin`. */
function readByStatus(status: number): boolean {
  return (
    status === HTTP_UNAUTHORIZED ||
    status === HTTP_FORBIDDEN ||
    status === HTTP_NOT_FOUND ||
    (status >= SERVER_ERRORS_MIN && status <= SERVER_ERRORS_MAX)
  );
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
      // The status first for the few that mean something to the probe (a 401, a 403, a 404, a 5xx can arrive as "too large"
      // when the length is missing); every other status past the cap, a 2xx, a 3xx, a 1xx or an odd one, is "not Jellyfin".
      // An explicit list, so a redirect is closed here and not by an assumption about what the transport can return.
      return readByStatus(answer.status)
        ? fromResponse({
            status: answer.status,
            location: null,
            body: "",
            finalUrl: answer.finalUrl,
          })
        : { kind: "failed", error: notJellyfin() };
    case "response":
      return fromResponse(answer);
  }
}

/**
 * R9 redirect adoption needs the answer's `Location`; a transport that refuses redirects gives it. A transport that
 * follows redirects itself (see `createFetchTransport`) reports a followed redirect as an ordinary answer with its final
 * URL, and that is the address kept ([addressOfFinalUrl]): so a server behind an http to https redirect, or "Require
 * HTTPS", connects and its final address is saved. An answer whose final URL cannot be believed is `Redirected`.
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
    // A transport that follows redirects says where the answer came from: that is the address to keep. It carries no
    // credential, so this only resolves the address; every later call is checked against its own origin.
    const reported = finalUrlReport(answer.finalUrl);
    // Unreported means "use current"; here (unlike ApiClient) that is not a failure.
    const landed =
      reported.kind === "unreported"
        ? current
        : reported.kind === "unbelieved"
          ? null
          : addressOfFinalUrl(original, current, reported.url, PROBE_ENDPOINT);
    return landed === null
      ? redirected()
      : ok(resolvedServer(landed, checked.value));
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

/**
 * Whether a failed `https` probe of a scheme-less address lets `http` be tried (the reference's `SchemeResolver.allowsHttpFallback`, R5 and
 * R6): the connection was refused, the network was unreachable, or the server answered the TLS hello in plain text. The reference's HTTP
 * stack names those causes; the fetch of Vega's React Native runtime does not: it rejects with one `TypeError("Network request failed")` and
 * no code, which the transport reports as "unnamed" (an `Unknown` error whose only cause is "unnamed", #270, #98). That is the very failure a
 * plain-http server gives to an `https` request, so it falls back the way the reference does for a refused connection. On a runtime that
 * exposes codes everything else stays final, as in the reference: every failure the transport can name (a certificate problem, a failed
 * handshake, a timeout, a DNS failure), a code this port does not recognise ("other": a reset, a revoked certificate), mixed codes, a failure
 * after the server answered, and any status the server answered. That list does NOT hold on the stick, where none of those carries a code and
 * all but an abort (named `AbortError`), an answered status and a failure after the server answered fall back.
 *
 * The cost of the widening, written plainly: on the stick an active attacker, or a bad certificate, that makes the https attempt fail with the
 * generic failure now reaches the http probe and then the cleartext prompt, where before no stick failure could. The guards that remain: the
 * probe is not sent with any credential this app holds (a request carries only `Accept`; the platform's cookie jar is emptied before a bare
 * address is probed when no session is held, see `SessionService`), the landing must be the same host (`addressOfFinalUrl`), an http
 * session is never stored, and any later password or Quick Connect secret waits for the user's yes to cleartext, which names the host.
 */
export function allowsHttpFallback(error: MediaServerError): boolean {
  return (
    error.kind === "ConnectionRefused" ||
    error.kind === "NetworkUnreachable" ||
    error.kind === "NotTls" ||
    (error.kind === "Unknown" &&
      error.causes.length === 1 &&
      error.causes[0] === "unnamed")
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
