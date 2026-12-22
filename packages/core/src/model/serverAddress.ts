// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { concealObject } from "./concealed";
import { classifyHost } from "./hostClassifier";
import { defaultPort, SCHEMES, schemeText, type Scheme } from "./scheme";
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
  const { scheme, host, port, subpath, viaFallback } = address;
  // TypeScript erases types at runtime and an address can be restored from storage: check the shapes too, so a
  // scheme spelled "http" or a fallback flag of `undefined` can never slip past the cleartext gate.
  if (!(SCHEMES as readonly string[]).includes(scheme)) {
    throw new ModelError("Not a scheme");
  }
  if (typeof host !== "string" || typeof subpath !== "string") {
    throw new ModelError("Not a usable host");
  }
  if (typeof viaFallback !== "boolean") {
    throw new ModelError("Not a fallback flag");
  }
  if (typeof port !== "number" || !Number.isInteger(port)) {
    throw new ModelError("Port out of range");
  }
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
  // A subpath is a path prefix only: a query or fragment, a backslash, a line separator or a dot segment would change
  // which endpoint a request reaches.
  if (/[?#\\\u2028\u2029]/.test(subpath))
    throw new ModelError("Malformed subpath");
  if (
    subpath
      .split("/")
      .some((part) => /^(?:\.|%2e){1,2}$/i.test(part) && part.length > 0)
  )
    throw new ModelError("Malformed subpath");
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
  // The host is hidden from JSON, console and inspect output (logs). `encodeStoredAddress` is the one way out.
  return concealObject(address, () => serverAddressToString(address));
}

/**
 * An address as a plain record. The address is configuration, not a credential: the app keeps the last server's address in
 * its plain settings (as the Fire app does). The secure-store-only rule applies to a record that holds ANY credential or secret
 * (an access token, a Quick Connect secret, a password): the stored session is one, and this is no permission to keep another
 * secret in plain storage. An address cannot carry one itself: `checkServerAddress` refuses userinfo in the host and a query or
 * fragment in the subpath (pinned in `serverAddress.test.ts`). The host is readable here: never log it or send it anywhere but the server.
 */
export interface StoredAddress {
  readonly scheme: Scheme;
  readonly host: string;
  readonly port: number;
  readonly subpath: string;
  readonly viaFallback: boolean;
}

export function encodeStoredAddress(address: ServerAddress): StoredAddress {
  return {
    scheme: address.scheme,
    host: address.host,
    port: address.port,
    subpath: address.subpath,
    viaFallback: address.viaFallback,
  };
}

function viaFallbackOf(value: unknown): boolean {
  if (typeof value !== "boolean") throw new ModelError("Not a fallback flag");
  return value;
}

/** A stored record decoded back into an address: the same rules as a typed one, so a tampered record is refused. */
export function decodeStoredAddress(value: unknown): ServerAddress {
  if (typeof value !== "object" || value === null) {
    throw new ModelError("Not a stored address");
  }
  const record = value as Readonly<Record<string, unknown>>;
  const { scheme, host, port, subpath, viaFallback } = record;
  if (scheme !== "Http" && scheme !== "Https") {
    throw new ModelError("Not a scheme");
  }
  if (typeof host !== "string") throw new ModelError("Not a usable host");
  if (typeof port !== "number") throw new ModelError("Port out of range");
  return serverAddress(
    scheme,
    host,
    port,
    typeof subpath === "string" ? subpath : "",
    // A stored record must say whether the address was reached by fallback: a missing flag is not read as "typed".
    viaFallbackOf(viaFallback),
  );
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

/**
 * The address as text for the address field: the base URL, but WITHOUT `http://` when `viaFallback`, so probing the
 * text derives the fallback (and its cleartext confirmation, even on a private host) again; `http://host` would drop it.
 */
export function serverAddressDisplayText(address: ServerAddress): string {
  const text = serverAddressBaseUrl(address);
  return address.viaFallback ? text.replace(/^http:\/\//, "") : text;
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
  const acknowledgement: CleartextAcknowledgement = { address };
  return concealObject(acknowledgement, () =>
    cleartextAcknowledgementToString(acknowledgement),
  );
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
