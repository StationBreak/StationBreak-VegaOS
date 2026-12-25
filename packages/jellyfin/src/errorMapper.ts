// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { MediaServerError } from "@stationbreak/core";

/**
 * Turns a failed call into a [MediaServerError], ported from the reference's `ErrorMapper.kt` (S0.3.4). No variant
 * carries a URL, hostname, header, token or message (Angua (Security) R11): the only diagnostic data is the class
 * names of the cause chain, and a transport failure is named by its kind alone.
 */

const STATUS_UNAUTHORIZED = 401;
const STATUS_FORBIDDEN = 403;
const STATUS_NOT_FOUND = 404;
const SERVER_ERRORS_MIN = 500;
const SERVER_ERRORS_MAX = 599;

/**
 * The error for an HTTP status that arrived as a response. [tokenBearing] is true for a call that sent a token: a
 * 401 then means the token is no longer good (`SessionExpired`) rather than a wrong password.
 */
export function fromStatus(
  code: number,
  tokenBearing = false,
): MediaServerError {
  switch (code) {
    case STATUS_UNAUTHORIZED:
      return tokenBearing
        ? { kind: "SessionExpired", causes: [] }
        : { kind: "HttpUnauthorized", causes: [] };
    case STATUS_FORBIDDEN:
      return { kind: "HttpForbidden", causes: [] };
    case STATUS_NOT_FOUND:
      return { kind: "NotFound", causes: [] };
    default:
      return code >= SERVER_ERRORS_MIN && code <= SERVER_ERRORS_MAX
        ? { kind: "ServerError", causes: [] }
        : { kind: "Unknown", causes: [] };
  }
}

/**
 * What a transport failure looked like from the platform's side. The fetch client names the failure; nothing of the
 * raw `Error` (a URL, a message) crosses this boundary.
 */
export type TransportFailure =
  | "dns"
  | "refused"
  | "unreachable"
  | "timeout"
  | "tls-untrusted"
  | "tls-hostname"
  | "tls-expired"
  | "tls-not-yet-valid"
  | "tls-handshake"
  | "not-tls"
  /**
   * The platform's fetch rejected with NO code at all (Vega's runtime: one `TypeError("Network request failed")` for every cause, #270). Not
   * a named failure: only a bare address's http fallback treats it as "the connection could not be made".
   */
  | "unnamed"
  /** A failure that carries a code this port does not recognise (a reset, a revoked certificate, mixed codes): final, never a fallback. */
  | "other";

/**
 * The error for a [TransportFailure]. A TLS certificate failure carries no evidence here (`certificate: null`):
 * the fetch client never sees the peer certificate.
 */
const KNOWN_FAILURES: ReadonlySet<string> = new Set([
  "dns",
  "refused",
  "unreachable",
  "timeout",
  "tls-untrusted",
  "tls-hostname",
  "tls-expired",
  "tls-not-yet-valid",
  "tls-handshake",
  "not-tls",
  "unnamed",
  "other",
]);

export function mapTransportFailure(why: TransportFailure): MediaServerError {
  // TypeScript erases the type: only a name from the fixed list is ever copied into an error (R11).
  const known = KNOWN_FAILURES.has(why);
  const causes: readonly string[] = [known ? why : "other"];
  switch (why) {
    case "dns":
      return { kind: "DnsFailure", causes };
    case "refused":
      return { kind: "ConnectionRefused", causes };
    case "unreachable":
      return { kind: "NetworkUnreachable", causes };
    case "timeout":
      return { kind: "Timeout", causes };
    case "tls-untrusted":
      return { kind: "TlsUntrusted", causes, certificate: null };
    case "tls-hostname":
      return { kind: "TlsHostnameMismatch", causes, certificate: null };
    case "tls-expired":
      return { kind: "TlsCertificateExpired", causes, certificate: null };
    case "tls-not-yet-valid":
      return { kind: "TlsCertificateNotYetValid", causes, certificate: null };
    case "tls-handshake":
      return { kind: "TlsHandshakeFailed", causes };
    case "not-tls":
      return { kind: "NotTls", causes };
    // Both are an `Unknown`; the one cause tells them apart (only "unnamed" lets a bare address try http).
    default:
      return { kind: "Unknown", causes };
  }
}

/**
 * Whether `error` is the platform's code-less failure and nothing else (`unnamed`, #270): what Vega's fetch gives for every connection that
 * is not made, so nothing about its cause can be said.
 */
export function isUnnamedFailure(error: MediaServerError): boolean {
  return (
    error.kind === "Unknown" &&
    error.causes.length === 1 &&
    error.causes[0] === ("unnamed" satisfies TransportFailure)
  );
}
