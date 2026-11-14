// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  AccessToken,
  QuickConnectSecret,
  canonicalIdOrNull,
  failure,
  normaliseId,
  ok,
  serverId,
  userId,
  type CanonicalId,
  type Library,
  type LibraryKind,
  type MediaServerError,
  type ServerId,
  type ServerResult,
  type UserId,
} from "@stationbreak/core";

/**
 * The shapes read from, and the one body written to, the Jellyfin API on the sign-in path. A read answer is untrusted
 * input: it is parsed in a `try`, checked field by field, and a bad one is `NotJellyfin`. The text of an answer is
 * never kept in an error.
 */

const HEX = "0123456789abcdef";

/** [text] as a JSON string literal: quote, backslash and control characters escaped, a lone surrogate escaped too. */
export function jsonQuote(text: string): string {
  let out = '"';
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    if (code === 0x22) out += '\\"';
    else if (code === 0x5c) out += "\\\\";
    else if (code < 0x20 || code === 0x7f) out += unicodeEscape(code);
    else if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += text.charAt(index) + text.charAt(index + 1);
        index++;
      } else out += unicodeEscape(code);
    } else if (code >= 0xdc00 && code <= 0xdfff) out += unicodeEscape(code);
    else out += text.charAt(index);
  }
  return `${out}"`;
}

function unicodeEscape(code: number): string {
  return `\\u${HEX[(code >> 12) & 15]}${HEX[(code >> 8) & 15]}${HEX[(code >> 4) & 15]}${HEX[code & 15]}`;
}

/**
 * The `AuthenticateByName` body, or null when the password is not well-formed UTF-8. The password's bytes are decoded
 * and written into the one string the transport needs; a JavaScript string can't be wiped, so that copy lives until it
 * is collected. The caller zero-fills its own byte array.
 */
export function passwordBody(
  username: string,
  password: Uint8Array,
): string | null {
  const text = decodeUtf8Strict(password);
  if (text === null) return null;
  return `{"Username":${jsonQuote(username)},"Pw":${jsonQuote(text)}}`;
}

/**
 * `bytes` as text, or null when they are not well-formed UTF-8 (overlong forms, surrogates, code points past U+10FFFF,
 * stray or missing continuation bytes). Written out rather than `new TextDecoder("utf-8", { fatal: true })`: on a Fire
 * TV stick (Vega OS 2.0, Hermes) that call failed, so every password sign-in was refused before anything was sent (the
 * fatal mode: a plain `new TextDecoder()`, as fetchTransport uses for response bodies, worked there, since the probe
 * read its answer). A
 * leading byte-order mark is kept as a character, as `ignoreBOM: true` did.
 */
export function decodeUtf8Strict(bytes: Uint8Array): string | null {
  let out = "";
  let i = 0;
  while (i < bytes.length) {
    const c = bytes[i];
    if (c < 0x80) {
      out += String.fromCharCode(c);
      i += 1;
      continue;
    }
    let more: number;
    let cp: number;
    let min: number;
    if (c >= 0xc2 && c <= 0xdf) {
      more = 1;
      cp = c & 0x1f;
      min = 0x80;
    } else if (c >= 0xe0 && c <= 0xef) {
      more = 2;
      cp = c & 0x0f;
      min = 0x800;
    } else if (c >= 0xf0 && c <= 0xf4) {
      more = 3;
      cp = c & 0x07;
      min = 0x10000;
    } else {
      return null;
    }
    if (i + more >= bytes.length) return null;
    for (let k = 1; k <= more; k++) {
      const d = bytes[i + k];
      if ((d & 0xc0) !== 0x80) return null;
      cp = (cp << 6) | (d & 0x3f);
    }
    if (cp < min || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
      return null;
    }
    out += String.fromCodePoint(cp);
    i += more + 1;
  }
  return out;
}

function malformed(): MediaServerError {
  return { kind: "NotJellyfin", causes: [] };
}

type Fields = Readonly<Record<string, unknown>>;

function asObject(value: unknown): Fields | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Fields)
    : null;
}

function parseObject(text: string): Fields | null {
  try {
    return asObject(JSON.parse(text));
  } catch {
    return null;
  }
}

/** `Policy.IsAdministrator`, false when there is no policy or it says anything but `true`. */
function isAdministrator(user: Fields): boolean {
  const policy = asObject(user["Policy"]);
  return policy !== null && policy["IsAdministrator"] === true;
}

/** What a successful `AuthenticateByName` carries. */
export interface AuthResult {
  readonly accessToken: AccessToken;
  readonly userId: UserId;
  readonly serverId: ServerId;
  readonly isAdministrator: boolean;
}

/** An `AuthenticationResult`: the token, the user and the server that issued it. */
export function decodeAuthResult(text: string): ServerResult<AuthResult> {
  const root = parseObject(text);
  if (root === null) return failure(malformed());
  const user = asObject(root["User"]);
  const token = root["AccessToken"];
  const server = root["ServerId"];
  const id = user === null ? undefined : user["Id"];
  if (
    user === null ||
    typeof token !== "string" ||
    typeof server !== "string" ||
    typeof id !== "string"
  ) {
    return failure(malformed());
  }
  try {
    return ok({
      accessToken: new AccessToken(token),
      userId: userId(id),
      serverId: serverId(server),
      isAdministrator: isAdministrator(user),
    });
  } catch {
    // A model check refused a value: its message could echo it, so it isn't kept.
    return failure(malformed());
  }
}

/** `GET /Users/Me`: who the token belongs to and whether that user is an administrator. */
export function decodeUserMe(
  text: string,
): ServerResult<{ readonly id: string; readonly isAdministrator: boolean }> {
  const user = parseObject(text);
  const id = user === null ? undefined : user["Id"];
  if (user === null || typeof id !== "string") return failure(malformed());
  return ok({ id, isAdministrator: isAdministrator(user) });
}

/** A Quick Connect request as the server issues it: the secret that spends it and the code the user types elsewhere. */
export interface Initiated {
  readonly secret: QuickConnectSecret;
  readonly code: string;
}

/** A displayed code is short and plain: digits only, so the server can't put words in front of the user. */
const CODE_SHAPE = /^[0-9]{4,10}$/;

/** `POST QuickConnect/Initiate`'s answer. */
export function decodeInitiated(text: string): ServerResult<Initiated> {
  const root = parseObject(text);
  const secret = root === null ? undefined : root["Secret"];
  const code = root === null ? undefined : root["Code"];
  if (typeof secret !== "string" || typeof code !== "string") {
    return failure(malformed());
  }
  if (!CODE_SHAPE.test(code)) return failure(malformed());
  try {
    return ok({ secret: new QuickConnectSecret(secret), code });
  } catch {
    return failure(malformed());
  }
}

/** `GET QuickConnect/Connect`'s answer: whether the user has approved the request. */
export function decodePoll(text: string): ServerResult<boolean> {
  const root = parseObject(text);
  if (root === null) return failure(malformed());
  return ok(root["Authenticated"] === true);
}

/** The body that spends a Quick Connect secret. */
export function quickConnectBody(secret: QuickConnectSecret): string {
  return `{"Secret":${jsonQuote(secret.reveal())}}`;
}

// The media surface: lenient, only the fields the port needs. An unknown field or value is ignored, never an error.

const MAX_LIBRARY_NAME_CHARS = 128;
const FALLBACK_LIBRARY_NAME = "Library";

/** A library's name as untrusted text: control, bidi and format characters dropped, length capped, never empty. */
function cleanLibraryName(name: string): string {
  const kept = Array.from(name)
    .filter((c) => !/[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}]/u.test(c))
    .slice(0, MAX_LIBRARY_NAME_CHARS)
    .join("")
    .trim();
  return kept === "" ? FALLBACK_LIBRARY_NAME : kept;
}

/** The library kind for a `CollectionType`: absent is mixed content, an unlisted type (music, playlists...) is none. */
function libraryKind(collectionType: unknown): LibraryKind | null {
  if (collectionType === undefined || collectionType === null) return "Mixed";
  switch (collectionType) {
    case "movies":
      return "Movies";
    case "tvshows":
      return "TvShows";
    case "homevideos":
      return "HomeVideos";
    case "musicvideos":
      return "MusicVideos";
    default:
      return null;
  }
}

/** The ID text of an item as the canonical form, or null when it is not an ID (braces and hyphens are accepted). */
function canonicalOrNull(text: unknown): CanonicalId | null {
  if (typeof text !== "string") return null;
  const normal = normaliseId(text);
  return normal === null ? null : canonicalIdOrNull(normal);
}

/**
 * `GET /UserViews`: the video-capable libraries. A view that is no video library is left out. A view whose ID is not an
 * ID is a server that isn't speaking Jellyfin, so the whole answer is `NotJellyfin`.
 */
export function decodeLibraries(
  text: string,
): ServerResult<readonly Library[]> {
  const root = parseObject(text);
  const items = root === null ? undefined : root["Items"];
  if (!Array.isArray(items)) return failure(malformed());
  const libraries: Library[] = [];
  const seen = new Set<string>();
  for (const entry of items) {
    const view = asObject(entry);
    if (view === null) return failure(malformed());
    const id = canonicalOrNull(view["Id"]);
    if (id === null) return failure(malformed());
    // A server that lists a library twice gets it once.
    if (seen.has(id)) continue;
    seen.add(id);
    const collectionType = view["CollectionType"];
    if (
      collectionType !== undefined &&
      collectionType !== null &&
      typeof collectionType !== "string"
    ) {
      return failure(malformed());
    }
    const kind = libraryKind(collectionType);
    if (kind === null) continue;
    const name = view["Name"];
    libraries.push({
      id,
      name: cleanLibraryName(typeof name === "string" ? name : ""),
      kind,
    });
  }
  return ok(libraries);
}

/** `GET /Items?ids=...`: only the IDs in the answer, as canonical IDs. */
export function decodeItemIds(
  text: string,
): ServerResult<readonly CanonicalId[]> {
  const root = parseObject(text);
  const items = root === null ? undefined : root["Items"];
  if (!Array.isArray(items)) return failure(malformed());
  const ids: CanonicalId[] = [];
  for (const entry of items) {
    const item = asObject(entry);
    const id = item === null ? null : canonicalOrNull(item["Id"]);
    if (id === null) return failure(malformed());
    ids.push(id);
  }
  return ok(ids);
}
