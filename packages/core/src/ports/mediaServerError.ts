// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { CertificateEvidence } from "../model/certificates";
import type { ServerVersion } from "../model/serverInfo";

/** A Kotlin `data class` base: every variant of [MediaServerError] carries the class names of its cause chain. */
interface WithCauses {
  readonly causes: readonly string[];
}

/**
 * Everything that can go wrong talking to a media server, as a closed set the UI can explain (S0.3.4).
 *
 * No variant carries a URL, hostname, header, token or `Error` (Angua (Security) R11): a raw exception from an SDK or
 * HTTP client can hold a URL in its message and must not cross the port. The caller already knows which host it asked
 * about. `causes` is the only diagnostic data: the class names of the cause chain, outermost first.
 */
export interface DnsFailure extends WithCauses {
  readonly kind: "DnsFailure";
}

export interface ConnectionRefused extends WithCauses {
  readonly kind: "ConnectionRefused";
}

export interface NetworkUnreachable extends WithCauses {
  readonly kind: "NetworkUnreachable";
}

export interface Timeout extends WithCauses {
  readonly kind: "Timeout";
}

/**
 * The certificate chain isn't trusted. Never a reason to fall back to `http`. `certificate` is what the failed
 * handshake saw, so the trust screen can offer a pin (only for a self-signed leaf); it is null when the failure wasn't
 * raised by the pinning trust manager.
 */
export interface TlsUntrusted extends WithCauses {
  readonly kind: "TlsUntrusted";
  readonly certificate: CertificateEvidence | null;
}

/** The name doesn't match the certificate. `certificate` is set when the leaf is also untrusted. */
export interface TlsHostnameMismatch extends WithCauses {
  readonly kind: "TlsHostnameMismatch";
  readonly certificate: CertificateEvidence | null;
}

/**
 * The leaf's validity has ended. A self-signed one can be pinned with a warning; a CA-chained one is a dead end
 * (Angua (Security)). If the clock is wrong the same words apply, see [TlsCertificateNotYetValid].
 */
export interface TlsCertificateExpired extends WithCauses {
  readonly kind: "TlsCertificateExpired";
  readonly certificate: CertificateEvidence | null;
}

/** The leaf's validity hasn't begun: the certificate is new, or this TV's clock is wrong. */
export interface TlsCertificateNotYetValid extends WithCauses {
  readonly kind: "TlsCertificateNotYetValid";
  readonly certificate: CertificateEvidence | null;
}

/**
 * The server presented a different certificate from the one pinned for it. `certificate` is the new one, for the same
 * confirm screen. Accepting it drops the stored session.
 */
export interface TlsCertificateChanged extends WithCauses {
  readonly kind: "TlsCertificateChanged";
  readonly certificate: CertificateEvidence | null;
}

/** The TLS handshake failed for another reason, for example a TLS 1.3-only proxy that API 25 can't speak. */
export interface TlsHandshakeFailed extends WithCauses {
  readonly kind: "TlsHandshakeFailed";
}

/** The server answered a TLS hello in plain text: the port speaks `http`. The only TLS error that may fall back. */
export interface NotTls extends WithCauses {
  readonly kind: "NotTls";
}

/** A bad password or an invalid token on a sign-in. A rejected stored token is [SessionExpired]. */
export interface HttpUnauthorized extends WithCauses {
  readonly kind: "HttpUnauthorized";
}

export interface HttpForbidden extends WithCauses {
  readonly kind: "HttpForbidden";
}

/** Something answered, but it isn't a Jellyfin server. */
export interface NotJellyfin extends WithCauses {
  readonly kind: "NotJellyfin";
}

/** A Jellyfin server older than 12.0 (ADR-0006). */
export interface UnsupportedVersion extends WithCauses {
  readonly kind: "UnsupportedVersion";
  readonly found: ServerVersion;
}

/** The server's startup wizard isn't finished. */
export interface ServerNotSetUp extends WithCauses {
  readonly kind: "ServerNotSetUp";
}

/** The server redirected somewhere the adapter won't follow (another host, port or path, or `https` to `http`). */
export interface Redirected extends WithCauses {
  readonly kind: "Redirected";
}

/**
 * The call was refused before anything was sent: this device's HTTP transport has not been shown to keep the call's
 * secret from a redirect (a transport that follows redirects can forward a request body, or a query, to another host).
 * Carries no address and no secret.
 */
export interface TransportUnsafe extends WithCauses {
  readonly kind: "TransportUnsafe";
}

/** Cleartext to this address needs a `CleartextAcknowledgement` for exactly it. */
export interface CleartextNotConfirmed extends WithCauses {
  readonly kind: "CleartextNotConfirmed";
}

/** The stored token was revoked or has expired. */
export interface SessionExpired extends WithCauses {
  readonly kind: "SessionExpired";
}

/** A stored token belongs to another server than the one answering. */
export interface ServerMismatch extends WithCauses {
  readonly kind: "ServerMismatch";
}

export interface QuickConnectDisabled extends WithCauses {
  readonly kind: "QuickConnectDisabled";
}

export interface ServerError extends WithCauses {
  readonly kind: "ServerError";
}

export interface InvalidAddress extends WithCauses {
  readonly kind: "InvalidAddress";
}

/** The server doesn't have what a call asked for (an item, a library). The probe reads a 404 as `NotJellyfin`. */
export interface NotFound extends WithCauses {
  readonly kind: "NotFound";
}

export interface Unknown extends WithCauses {
  readonly kind: "Unknown";
}

/** The closed set of [MediaServerError] variants. */
export type MediaServerError =
  | DnsFailure
  | ConnectionRefused
  | NetworkUnreachable
  | Timeout
  | TlsUntrusted
  | TlsHostnameMismatch
  | TlsCertificateExpired
  | TlsCertificateNotYetValid
  | TlsCertificateChanged
  | TlsHandshakeFailed
  | NotTls
  | HttpUnauthorized
  | HttpForbidden
  | NotJellyfin
  | UnsupportedVersion
  | ServerNotSetUp
  | Redirected
  | TransportUnsafe
  | CleartextNotConfirmed
  | SessionExpired
  | ServerMismatch
  | QuickConnectDisabled
  | ServerError
  | InvalidAddress
  | NotFound
  | Unknown;

/** The variant names of [MediaServerError], in the order of the Kotlin sealed hierarchy. */
export const MEDIA_SERVER_ERROR_KINDS = [
  "DnsFailure",
  "ConnectionRefused",
  "NetworkUnreachable",
  "Timeout",
  "TlsUntrusted",
  "TlsHostnameMismatch",
  "TlsCertificateExpired",
  "TlsCertificateNotYetValid",
  "TlsCertificateChanged",
  "TlsHandshakeFailed",
  "NotTls",
  "HttpUnauthorized",
  "HttpForbidden",
  "NotJellyfin",
  "UnsupportedVersion",
  "ServerNotSetUp",
  "Redirected",
  "TransportUnsafe",
  "CleartextNotConfirmed",
  "SessionExpired",
  "ServerMismatch",
  "QuickConnectDisabled",
  "ServerError",
  "InvalidAddress",
  "NotFound",
  "Unknown",
] as const;

/** One variant's name. */
export type MediaServerErrorKind = (typeof MEDIA_SERVER_ERROR_KINDS)[number];

function causesText(error: WithCauses): string {
  return `[${error.causes.join(", ")}]`;
}

/**
 * A diagnostic text for an error, showing only its variant, its cause class names, and the found version when that
 * has one. No host, URL, header or certificate material is ever shown.
 */
export function mediaServerErrorToString(error: MediaServerError): string {
  if (error.kind === "UnsupportedVersion") {
    return `UnsupportedVersion(found=${error.found.toString()}, causes=${causesText(error)})`;
  }
  return `${error.kind}(causes=${causesText(error)})`;
}
