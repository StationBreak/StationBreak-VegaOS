// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type {
  MediaServerError,
  MediaServerErrorKind,
} from "@stationbreak/core";
import type { TransportFailure } from "@stationbreak/jellyfin";
import { PRODUCT_NAME } from "./setupText";

// The Fire app's error-copy table (`feature/onboarding/.../server/ErrorCopy.kt`, the `error_*` strings): a plain sentence, a small
// details line naming the technical cause, and the one next step (decision 5). A `Record` over every kind, so a new kind is a
// compile error here rather than a blank line on the TV. Fixed text: the error carries no server text, address or token.

export type ErrorAction = "Retry" | "EditAddress";

export interface ErrorCopy {
  readonly message: string;
  readonly details: string;
  readonly primary: ErrorAction;
  /** Network errors offer a second step, Edit address. */
  readonly secondary?: ErrorAction;
}

/** The oldest Jellyfin version StationBreak works with (ADR-0006), shown in the "server too old" message. */
export const MINIMUM_VERSION = "12.0";

const network = (message: string, details: string): ErrorCopy => ({
  message,
  details,
  primary: "Retry",
  secondary: "EditAddress",
});
const edit = (message: string, details: string): ErrorCopy => ({
  message,
  details,
  primary: "EditAddress",
});
const retry = (message: string, details: string): ErrorCopy => ({
  message,
  details,
  primary: "Retry",
});

/** A dead end: without a way to pin a certificate (docs/design/signin-vs-fire.md) every TLS error offers Edit address only. */
const tls = edit;

const ALL: Record<
  Exclude<MediaServerErrorKind, "UnsupportedVersion">,
  ErrorCopy
> = {
  DnsFailure: network(
    "This TV can’t find a server with that name. Check the spelling, or try the server’s IP address.",
    "Name lookup failed",
  ),
  ConnectionRefused: network(
    `Nothing is accepting connections at that address. Check the port, and that ${PRODUCT_NAME} is running.`,
    "Connection refused",
  ),
  NetworkUnreachable: network(
    "This TV can’t reach the network. Check its Wi-Fi or Ethernet connection.",
    "Network unreachable",
  ),
  Timeout: network(
    "The server didn’t answer in time. Check that it is turned on and on the same network.",
    "Timed out",
  ),
  NotJellyfin: edit(
    `Something answered, but it doesn’t look like ${PRODUCT_NAME}. Check the address and the port.`,
    `Not a ${PRODUCT_NAME} server`,
  ),
  ServerNotSetUp: retry(
    `This ${PRODUCT_NAME} server hasn’t finished its first-time setup. Finish setup in a web browser, then try again.`,
    "Server setup not finished",
  ),
  Redirected: edit(
    "The server sent StationBreak to another address. Enter the address you use in a web browser.",
    "Redirect not followed",
  ),
  InvalidAddress: edit(
    "That doesn’t look like a server address. Use a name or an IP address, with a port if the server needs one.",
    "Address not valid",
  ),
  TlsUntrusted: tls(
    "This TV doesn’t trust the server’s security certificate.",
    "Certificate not trusted",
  ),
  TlsHostnameMismatch: tls(
    "The server’s security certificate is for a different name than the one you typed.",
    "Certificate name mismatch",
  ),
  TlsCertificateExpired: tls(
    "The server’s security certificate has expired, or this TV’s date and time are wrong. Renew the certificate on the server, or check the TV’s date and time.",
    "Certificate expired",
  ),
  TlsCertificateNotYetValid: tls(
    "The server’s security certificate isn’t valid yet. Check this TV’s date and time, and the server’s.",
    "Certificate not yet valid",
  ),
  TlsCertificateChanged: tls(
    "The server’s security certificate is different from the one this TV trusted before, and it can’t be verified. Check the certificate on the server.",
    "Certificate changed",
  ),
  TlsHandshakeFailed: tls(
    "This TV could not set up a secure connection. The server may use security settings this TV can’t use.",
    "Secure connection failed",
  ),
  NotTls: tls(
    "That address starts with https, but the server isn’t using encryption on that port. Check the port.",
    "Server did not speak TLS",
  ),
  ServerError: retry(
    "The server reported a problem. Wait a moment, then try again.",
    "Server error",
  ),
  NotFound: edit(
    "The server answered, but not with what StationBreak expected. Check the address.",
    "Not found",
  ),
  Unknown: retry(
    "Something unexpected went wrong. Try again.",
    "Unknown error",
  ),
  HttpUnauthorized: edit(
    "Wrong username or password. Check both, then sign in.",
    "Unauthorized",
  ),
  HttpForbidden: edit(
    "The server refused this sign-in. Ask whoever runs it to check that this account and this TV are allowed.",
    "Forbidden",
  ),
  CleartextNotConfirmed: edit(
    "This address needs your confirmation before connecting without encryption.",
    "Unencrypted connection not confirmed",
  ),
  SessionExpired: edit(
    "The server no longer accepts this sign-in.",
    "Session expired",
  ),
  ServerMismatch: edit(
    "The server at this address is not the one you signed in to before.",
    "Server changed",
  ),
  QuickConnectDisabled: edit(
    "Quick Connect is turned off on this server. Sign in with your username and password instead.",
    "Quick Connect disabled",
  ),
  // No Fire entry (the Fire transport has no such error): Vega's own line, with the one step that can change it.
  TransportUnsafe: edit(
    "This device cannot sign in to this address safely. Nothing was sent.",
    "Not allowed",
  ),
};

// No Fire equivalent.
const NOT_REACHED = network(
  "This TV couldn’t connect to the server. Check that it is turned on and on the same network, and check the address.",
  "Connection failed",
);

/** What the screen says about `error`; "Server version too old" names the version found. */
export function copyFor(error: MediaServerError): ErrorCopy {
  if (error.kind === "UnsupportedVersion") {
    return edit(
      `This ${PRODUCT_NAME} server is version ${error.found.toString()}. StationBreak needs ${MINIMUM_VERSION} or newer, so the server needs updating.`,
      "Server version too old",
    );
  }
  // Vega's fetch names no cause (#270), so an unreachable server, a wrong address and a refused certificate all look alike
  // (`unnamed`, `errorMapper.ts`). Fire can name them; here the line says only that no connection was made.
  if (
    error.kind === "Unknown" &&
    error.causes.includes("unnamed" satisfies TransportFailure)
  ) {
    return NOT_REACHED;
  }
  return ALL[error.kind];
}

/**
 * The copy of a sign-in outcome's `kind`: the table's entry, or (for the kinds that carry no entry of their own: a version needs the
 * number found, and a replaced attempt is no server error) the service's own fixed `message` under the "Unknown error" details.
 */
export function copyForKind(
  kind: MediaServerErrorKind | "MissingInput" | "Superseded",
  message: string,
): ErrorCopy {
  if (
    kind === "MissingInput" ||
    kind === "Superseded" ||
    kind === "UnsupportedVersion"
  ) {
    return edit(message, ALL.Unknown.details);
  }
  return ALL[kind];
}

/** Fire's `blankAddress` and `blankUsername`: nothing was sent, so these are no server error. */
export const blankCopy = (text: {
  readonly message: string;
  readonly details: string;
}): ErrorCopy => ({ ...text, primary: "EditAddress" });
