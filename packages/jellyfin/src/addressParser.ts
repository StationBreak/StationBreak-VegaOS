// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  classifyHost,
  concealObject,
  defaultPort,
  failure,
  ok,
  serverAddress,
  type ServerAddress,
  type ServerResult,
  type Scheme,
} from "@stationbreak/core";

/**
 * What the user typed, normalised but not yet resolved: `scheme` and `port` are null when they weren't typed, and are
 * filled in per scheme by `candidateAt`. No port is guessed: `192.168.1.10` is port 80 or 443, never 8096.
 */
export interface AddressCandidate {
  readonly scheme: Scheme | null;
  readonly host: string;
  readonly port: number | null;
  readonly subpath: string;
}

const MAX_INPUT_CHARS = 2048;
const MAX_HOST_CHARS = 253;
const MIN_PORT = 1;
const MAX_PORT = 65_535;
const PORT_TEXT_LIMIT = 15;
const IPV4_PARTS = 4;
const BYTE_MAX = 255;

/** Anything below this is a control character or a space; anything from `FIRST_NON_ASCII` up is not ASCII. */
const LOWEST_PRINTABLE = 0x21;
const FIRST_NON_ASCII = 0x7f;

const SLASH_CODE = 0x2f;
const QUESTION_CODE = 0x3f;
const HASH_CODE = 0x23;
const PERCENT_CODE = 0x25;

const SLASH = "/";
const COLON = ":";
const DOT = ".";
const BACKSLASH = "\\";
const AT = "@";
const OPEN_BRACKET = "[";
const CLOSE_BRACKET = "]";
const SCHEME_SEPARATOR = "://";
const HTTP_TEXT = "http";
const HTTPS_TEXT = "https";
const WEB_CLIENT = "web";
const WEB_CLIENT_PAGE = "index.html";

/** The scheme `discover` tries first, so the one a candidate with no typed scheme is checked against. */
const DEFAULT_SCHEME: Scheme = "Https";

const DIGITS_ONLY = /^[0-9]+$/;
const NUMERIC_LABEL = /^(?:[0-9]+|0[xX][0-9a-fA-F]*)$/;
const DECIMAL_OCTET = /^(?:0|[1-9][0-9]{0,2})$/;
const HEX_PAIR = /^[0-9a-fA-F]{2}$/;
const DOT_SEGMENT = /^(?:\.|%2e){1,2}$/i;

/**
 * Turns what a user typed into an `AddressCandidate` (S0.3.1), by hand: the Vega runtime's `URL` is incomplete, so no
 * URL parser is used. Rejects with a bare `InvalidAddress` that never repeats the input, which may hold a password:
 * empty input, user-info, a scheme other than `http`/`https`, a bad port, a malformed host, and every numeric host
 * spelling that isn't strict dotted-decimal (Angua (Security) R8).
 *
 * Deliberate difference from the Kotlin, which leans on OkHttp's `HttpUrl`: the text must be printable ASCII, so an
 * internationalised host name has to be typed in its `xn--` form, and a path cannot hold non-ASCII either. OkHttp
 * would take the Unicode spelling and punycode it.
 */
export function parseAddress(input: string): ServerResult<AddressCandidate> {
  // Untyped callers (a bridge, JSON) can pass anything; and no real address is this long.
  if (typeof input !== "string" || input.length > MAX_INPUT_CHARS) {
    return invalidAddress();
  }
  const text = input.trim();
  // `https//host` (a dropped colon) would read as a host named "https"; the reference does that, a typo is not worth keeping its parity.
  if (/^https?\/\//i.test(text)) return invalidAddress();
  const candidate = candidateOf(text);
  return candidate === null ? invalidAddress() : ok(candidate);
}

/** The address once a scheme is chosen: a typed port wins, else the scheme's own default. */
export function candidateAt(
  candidate: AddressCandidate,
  scheme: Scheme,
): ServerAddress {
  return serverAddress(
    scheme,
    candidate.host,
    candidate.port ?? defaultPort(scheme),
    candidate.subpath,
  );
}

/** The address when the user typed a scheme, else null: there is nothing to ask a cleartext question about yet. */
export function candidateExplicit(
  candidate: AddressCandidate,
): ServerAddress | null {
  return candidate.scheme === null
    ? null
    : candidateAt(candidate, candidate.scheme);
}

function invalidAddress(): ServerResult<AddressCandidate> {
  return failure({ kind: "InvalidAddress", causes: [] });
}

function candidateOf(text: string): AddressCandidate | null {
  if (text.length === 0) return null;
  if (hasForbiddenCharacter(text)) return null;
  // A backslash is a path separator to some parsers and an authority delimiter to others: refuse the ambiguity.
  if (text.includes(BACKSLASH)) return null;
  const split = splitScheme(text);
  if (split === null) return null;
  const { authority, path } = splitAuthority(split.rest);
  if (authority.length === 0) return null;
  if (authority.includes(AT)) return null;
  const hostAndPort = splitHostAndPort(authority);
  if (hostAndPort === null) return null;
  const host = withoutTrailingDot(hostAndPort.host.toLowerCase());
  if (!isUsableHost(host)) return null;
  const subpath = subpathOf(path);
  if (subpath === null) return null;
  if (host.length > MAX_HOST_CHARS) return null;
  const candidate: AddressCandidate = {
    scheme: split.scheme,
    host,
    port: hostAndPort.port,
    subpath,
  };
  // The core address is the last word: it also refuses a host or a subpath the classifier alone would let through.
  if (!buildsCleanly(candidate)) return null;
  // The host is sensitive in diagnostics, so the candidate hides it from JSON, console and inspect like an address.
  return concealObject(
    candidate,
    () =>
      `AddressCandidate(scheme=${candidate.scheme ?? "none"}, host=<redacted>)`,
  );
}

function hasForbiddenCharacter(text: string): boolean {
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    if (code < LOWEST_PRINTABLE || code >= FIRST_NON_ASCII) return true;
  }
  return false;
}

interface SplitScheme {
  readonly scheme: Scheme | null;
  readonly rest: string;
}

/** `http://` or `https://` at the front, in any case; any other `xxx://` is an invalid address. */
function splitScheme(text: string): SplitScheme | null {
  const index = text.indexOf(SCHEME_SEPARATOR);
  if (index < 0) return { scheme: null, rest: text };
  const prefix = text.slice(0, index).toLowerCase();
  const rest = text.slice(index + SCHEME_SEPARATOR.length);
  if (prefix === HTTP_TEXT) return { scheme: "Http", rest };
  if (prefix === HTTPS_TEXT) return { scheme: "Https", rest };
  return null;
}

interface SplitAuthority {
  readonly authority: string;
  readonly path: string;
}

/**
 * The authority up to the first `/`, `?` or `#`, and the path. The reference drops the query and the fragment (its
 * `HttpUrl` does), so only the path part of the tail is kept.
 */
function splitAuthority(rest: string): SplitAuthority {
  const end = indexOfFirst(rest, [SLASH_CODE, QUESTION_CODE, HASH_CODE]);
  const authority = rest.slice(0, end);
  const tail = rest.slice(end);
  const pathEnd = indexOfFirst(tail, [QUESTION_CODE, HASH_CODE]);
  return { authority, path: tail.slice(0, pathEnd) };
}

function indexOfFirst(text: string, codes: readonly number[]): number {
  for (let index = 0; index < text.length; index++) {
    if (codes.includes(text.charCodeAt(index))) return index;
  }
  return text.length;
}

interface SplitHostAndPort {
  readonly host: string;
  readonly port: number | null;
}

/** `[ipv6]` with an optional `:port`, or a name/IPv4 up to the last `:` followed by an optional typed port. */
function splitHostAndPort(authority: string): SplitHostAndPort | null {
  if (authority.startsWith(OPEN_BRACKET)) {
    const close = authority.indexOf(CLOSE_BRACKET);
    if (close < 0) return null;
    const host = authority.slice(OPEN_BRACKET.length, close);
    // Brackets are for IPv6 literals only: `[nas.local]` is not a host.
    if (!host.includes(COLON)) return null;
    const after = authority.slice(close + CLOSE_BRACKET.length);
    if (after.length === 0) return { host, port: null };
    if (!after.startsWith(COLON)) return null;
    const port = parsePort(after.slice(COLON.length));
    return port === null ? null : { host, port };
  }
  const colon = authority.lastIndexOf(COLON);
  if (colon < 0) return { host: authority, port: null };
  const host = authority.slice(0, colon);
  // An IPv6 literal that isn't in brackets is not a host with a port.
  if (host.includes(COLON)) return null;
  const port = parsePort(authority.slice(colon + COLON.length));
  return port === null ? null : { host, port };
}

/** Digits only, no sign, in 1..65535; an empty text after the `:` is not a port. */
function parsePort(text: string): number | null {
  if (!DIGITS_ONLY.test(text) || text.length > PORT_TEXT_LIMIT) return null;
  const value = Number.parseInt(text, 10);
  if (!(value >= MIN_PORT && value <= MAX_PORT)) return null;
  return value;
}

/** What the Kotlin `withoutTrailingDot` does: one trailing dot is the root label, and a single label keeps it. */
function withoutTrailingDot(host: string): string {
  if (!host.endsWith(DOT) || host.includes(COLON)) return host;
  const bare = host.slice(0, host.length - DOT.length);
  return bare.includes(DOT) ? bare : host;
}

function isUsableHost(host: string): boolean {
  if (host.length === 0) return false;
  // Only strict dotted-decimal IPv4 may look numeric: 2130706433, 0x7f.1, 127.1 and 0177.0.0.1 are all refused.
  if (isNumericSpelling(host) && !isStrictIpv4(host)) return false;
  return classifyHost(host) !== "Invalid";
}

/** True when the last label is digits or a hex number, as in inet_aton: the whole name is then meant as an address. */
function isNumericSpelling(host: string): boolean {
  if (host.includes(COLON)) return false;
  const bare = host.endsWith(DOT)
    ? host.slice(0, host.length - DOT.length)
    : host;
  const labels = bare.split(DOT);
  return NUMERIC_LABEL.test(labels[labels.length - 1]);
}

function isStrictIpv4(host: string): boolean {
  const parts = host.split(DOT);
  if (parts.length !== IPV4_PARTS) return false;
  for (const part of parts) {
    if (!DECIMAL_OCTET.test(part) || Number.parseInt(part, 10) > BYTE_MAX)
      return false;
  }
  return true;
}

/** True when the core builds the address, so the subpath it refuses (`?`, `#`, dot segments) never gets this far. */
function buildsCleanly(candidate: AddressCandidate): boolean {
  try {
    candidateAt(candidate, candidate.scheme ?? DEFAULT_SCHEME);
    return true;
  } catch {
    return false;
  }
}

/** `""` or `/a/b` with no trailing slash, or null when a segment could change which endpoint a request reaches. */
function subpathOf(path: string): string | null {
  if (path.length === 0) return "";
  const segments: string[] = [];
  for (const segment of path.split(SLASH)) {
    if (segment.length > 0) segments.push(segment);
  }
  const kept = withoutWebClient(segments);
  for (const segment of kept) {
    if (DOT_SEGMENT.test(segment)) return null;
    if (!hasWellFormedEscapes(segment)) return null;
  }
  return kept.length === 0 ? "" : SLASH + kept.join(SLASH);
}

/** The web client lives at `<base>/web/index.html`; users paste that, and it is not part of the server's base. */
function withoutWebClient(segments: readonly string[]): readonly string[] {
  const count = segments.length;
  if (count === 0) return segments;
  if (segments[count - 1].toLowerCase() === WEB_CLIENT)
    return segments.slice(0, count - 1);
  if (count >= 2 && segments[count - 2].toLowerCase() === WEB_CLIENT) {
    if (segments[count - 1].toLowerCase() === WEB_CLIENT_PAGE) {
      return segments.slice(0, count - 2);
    }
  }
  return segments;
}

/** A `%` must introduce two hex digits, so a broken escape is refused rather than sent as it stands. */
function hasWellFormedEscapes(text: string): boolean {
  for (let index = 0; index < text.length; index++) {
    if (text.charCodeAt(index) !== PERCENT_CODE) continue;
    const pair = text.slice(index + 1, index + 3);
    if (!HEX_PAIR.test(pair)) return false;
    // An escape that would decode to a control character or a delimiter comes back after the raw check if anything
    // ever decodes the path, so it is refused here.
    const code = parseInt(pair, 16);
    if (code < 0x20 || code === 0x7f) return false;
    if (code === 0x2f || code === 0x5c || code === 0x3f || code === 0x23) {
      return false;
    }
    index += 2;
  }
  return true;
}
