// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { classifyHost } from "./hostClassifier";
import { defaultPort, schemeText, type Scheme } from "./scheme";
import { ModelError } from "./types";

const MIN_PORT = 1;
const MAX_PORT = 65_535;

/** Kotlin's `Char.isISOControl`: U+0000..U+001F and U+007F..U+009F, which are all single code units. */
function isForbidden(code: number): boolean {
  return (code >= 0x00 && code <= 0x1f) || (code >= 0x7f && code <= 0x9f);
}

function hasForbiddenCharacter(text: string): boolean {
  for (let index = 0; index < text.length; index++) {
    if (isForbidden(text.charCodeAt(index))) return true;
  }
  return false;
}

/**
 * One canonical, validated media server address. It is a plain value: equality compares every part, which is what
 * makes a `CleartextAcknowledgement`'s "same address" check exact.
 *
 * `host` is lower-case, without brackets for an IPv6 literal, and without a trailing dot (except a single label,
 * where the dot is what makes it an absolute name such as `ai.`). `port` is always explicit (the scheme's default
 * when the user typed none). `subpath` is empty or starts with `/` and has no trailing `/`. `viaFallback` is true
 * when the `http` scheme was chosen by falling back after `https` failed, not typed.
 * Neither `host` nor `subpath` holds a control character, and `host` no `=`.
 *
 * Not a secret, but the host is sensitive in diagnostics (S3.6.1), so `serverAddressToString` redacts it.
 */
export interface ServerAddress {
  readonly scheme: Scheme;
  readonly host: string;
  readonly port: number;
  readonly subpath: string;
  readonly viaFallback: boolean;
}

/**
 * Throws `ModelError` with the Kotlin `init`'s reason when the address is not one the parser could have built. An
 * address restored from storage or built by a fake is held to the same rules, so no ambiguous numeric spelling
 * reaches a request.
 */
export function checkServerAddress(address: ServerAddress): void {
  const { host, port, subpath } = address;
  if (!(host.length > 0 && host === host.toLowerCase())) {
    throw new ModelError("An address needs a lower-case host");
  }
  if (classifyHost(host) === "Invalid")
    throw new ModelError("Not a usable host");
  if (!(port >= MIN_PORT && port <= MAX_PORT)) {
    throw new ModelError("Port out of range");
  }
  // The record is stored as `key=value` lines: a line break in a part could forge another line (defence in depth).
  // '=' is fine in a value, which is split on its first '=', and OkHttp leaves it unencoded in a path.
  if (hasForbiddenCharacter(host)) throw new ModelError("Not a usable host");
  if (host.includes("=")) throw new ModelError("Not a usable host");
  if (hasForbiddenCharacter(subpath)) throw new ModelError("Malformed subpath");
  if (!(
    subpath === "" ||
    (subpath.startsWith("/") && !subpath.endsWith("/"))
  )) {
    throw new ModelError("Malformed subpath");
  }
}

/** A checked `ServerAddress` from its five parts (`subpath` and `viaFallback` default as the Kotlin does). */
export function serverAddress(
  scheme: Scheme,
  host: string,
  port: number,
  subpath = "",
  viaFallback = false,
): ServerAddress {
  const address: ServerAddress = { scheme, host, port, subpath, viaFallback };
  checkServerAddress(address);
  return address;
}

/** A checked copy with some parts replaced, as the Kotlin `data class`'s `copy` (which runs the `init` too). */
export function copyServerAddress(
  address: ServerAddress,
  overrides: Partial<ServerAddress>,
): ServerAddress {
  return serverAddress(
    overrides.scheme ?? address.scheme,
    overrides.host ?? address.host,
    overrides.port ?? address.port,
    overrides.subpath ?? address.subpath,
    overrides.viaFallback ?? address.viaFallback,
  );
}

/** True when the two addresses are the same server, part for part. */
export function serverAddressesEqual(
  a: ServerAddress,
  b: ServerAddress,
): boolean {
  return (
    a.scheme === b.scheme &&
    a.host === b.host &&
    a.port === b.port &&
    a.subpath === b.subpath &&
    a.viaFallback === b.viaFallback
  );
}

/**
 * True when this address is the same server as `other`: the same host and subpath, and the same port, or the result
 * of an `http` to `https` upgrade of `other` (on `https`'s default port or `other`'s own). Never a downgrade. A
 * stored token follows an adopted redirect this way and nothing else (token binding, R1).
 */
export function bindsTo(address: ServerAddress, other: ServerAddress): boolean {
  const samePlace =
    address.host === other.host && address.subpath === other.subpath;
  const unchanged =
    address.scheme === other.scheme && address.port === other.port;
  const upgraded =
    address.scheme === "Https" &&
    other.scheme === "Http" &&
    (address.port === defaultPort("Https") || address.port === other.port);
  return samePlace && (unchanged || upgraded);
}

/**
 * True for `http` that the user has not been asked about: to a host that isn't private (see `classifyHost`), or
 * reached by `viaFallback` even on a private host (owner decision, ADR-0014). The user must confirm that the
 * password and token will travel unencrypted before the adapter sends either. Dropping the fallback rule is
 * deleting `address.viaFallback ||`.
 */
export function cleartextNeedsConfirmation(address: ServerAddress): boolean {
  return (
    address.scheme === "Http" &&
    (address.viaFallback || classifyHost(address.host) !== "Private")
  );
}

/** `scheme://host[:port][/subpath]`, the port left out when it is the scheme's default. */
export function serverAddressBaseUrl(address: ServerAddress): string {
  const hostText = address.host.includes(":")
    ? `[${address.host}]`
    : address.host;
  const portText =
    address.port === defaultPort(address.scheme) ? "" : `:${address.port}`;
  return `${schemeText(address.scheme)}://${hostText}${portText}${address.subpath}`;
}

/** `ServerAddress` as text, with the host and the subpath redacted. */
export function serverAddressToString(address: ServerAddress): string {
  const shown =
    `scheme=${address.scheme}, port=${address.port}, ` +
    `viaFallback=${address.viaFallback}`;
  return `ServerAddress(${shown}, host=<redacted>, subpath=<redacted>)`;
}

/**
 * The user's confirmation that cleartext to `address` is acceptable. It is built from one `ServerAddress` and
 * `acknowledgementMatches` accepts only that exact address, so an acknowledgement given for one server cannot be
 * spent on another.
 */
export interface CleartextAcknowledgement {
  readonly address: ServerAddress;
}

export function cleartextAcknowledgement(
  address: ServerAddress,
): CleartextAcknowledgement {
  return { address };
}

export function acknowledgementMatches(
  acknowledgement: CleartextAcknowledgement,
  other: ServerAddress,
): boolean {
  return serverAddressesEqual(acknowledgement.address, other);
}

/** The acknowledgement as text, with its address's host redacted as `serverAddressToString` redacts it. */
export function cleartextAcknowledgementToString(
  acknowledgement: CleartextAcknowledgement,
): string {
  return `CleartextAcknowledgement(address=${serverAddressToString(acknowledgement.address)})`;
}
