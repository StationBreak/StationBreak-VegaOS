// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { ModelError } from "./types";

/**
 * A secret never shows itself: `toString` and `toJSON` give a fixed placeholder, and the raw value is held outside
 * the instance so that printing, spreading or serialising one cannot reveal it. `reveal()` is the one way to read
 * it, and only the header builder, the session serialiser and the Quick Connect request may call it.
 */

/** Kotlin's `Char.isWhitespace`, so "blank" means what it means to Kotlin and not to JavaScript's `trim`. */
function isWhitespace(code: number): boolean {
  switch (code) {
    case 0x09:
    case 0x0a:
    case 0x0b:
    case 0x0c:
    case 0x0d:
    case 0x20:
    case 0x1680:
    case 0x205f:
    case 0x3000:
      return true;
    default:
      return (
        (code >= 0x1c && code <= 0x1f) ||
        (code >= 0x2000 && code <= 0x2006) ||
        (code >= 0x2008 && code <= 0x200a) ||
        code === 0x2028 ||
        code === 0x2029
      );
  }
}

/** Kotlin's `CharSequence.isBlank`. */
function isBlank(text: string): boolean {
  for (let index = 0; index < text.length; index++) {
    if (!isWhitespace(text.charCodeAt(index))) return false;
  }
  return true;
}

/** Kotlin's `String.hashCode`, so an equal secret hashes equally. */
function stringHash(text: string): number {
  let hash = 0;
  for (let index = 0; index < text.length; index++) {
    hash = (Math.imul(31, hash) + text.charCodeAt(index)) | 0;
  }
  return hash;
}

/** A per-process salt, so a secret's hash is not a stable fingerprint that could leak through a log. */
const HASH_SALT = Math.floor(Math.random() * 0x7fffffff);

/** Compares two strings in time that depends only on their lengths, not on where they first differ. */
function constantTimeEquals(a: string, b: string): boolean {
  let difference = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index++) {
    difference |= (a.charCodeAt(index) || 0) ^ (b.charCodeAt(index) || 0);
  }
  return difference === 0;
}

/**
 * A credential goes into an `Authorization` header as `Token="..."`, so it may hold only printable ASCII without a
 * space, a quote, a comma or a backslash. Anything else could add a header parameter or a header line.
 */
function isHeaderSafeCredential(text: string): boolean {
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    if (code < 0x21 || code > 0x7e) return false;
    if (code === 0x22 || code === 0x2c || code === 0x5c) return false;
  }
  return text.length > 0;
}

const TOKEN_VALUES = new WeakMap<AccessToken, string>();
const SECRET_VALUES = new WeakMap<QuickConnectSecret, string>();

/** A user-scoped Jellyfin access token. It never shows itself; `reveal()` is the one way to read it. */
export class AccessToken {
  constructor(reveal: string) {
    if (isBlank(reveal)) throw new ModelError("A token can't be blank");
    if (!isHeaderSafeCredential(reveal)) {
      throw new ModelError("A token holds a character that is not allowed");
    }
    TOKEN_VALUES.set(this, reveal);
  }

  reveal(): string {
    const held = TOKEN_VALUES.get(this);
    if (held === undefined)
      throw new ModelError("An AccessToken always holds its value");
    return held;
  }

  equals(other: unknown): boolean {
    return (
      other instanceof AccessToken &&
      constantTimeEquals(
        TOKEN_VALUES.get(other) ?? "",
        TOKEN_VALUES.get(this) ?? "",
      )
    );
  }

  hashCode(): number {
    const held = TOKEN_VALUES.get(this);
    return stringHash(held === undefined ? "" : held) ^ HASH_SALT;
  }

  toString(): string {
    return "AccessToken(***)";
  }

  toJSON(): string {
    return "AccessToken(***)";
  }
}

/** The secret of a Quick Connect request. It is a credential: it never reaches a UI state, a log or an error. */
export class QuickConnectSecret {
  constructor(reveal: string) {
    if (isBlank(reveal)) throw new ModelError("A secret can't be blank");
    if (!isHeaderSafeCredential(reveal)) {
      throw new ModelError("A secret holds a character that is not allowed");
    }
    SECRET_VALUES.set(this, reveal);
  }

  reveal(): string {
    const held = SECRET_VALUES.get(this);
    if (held === undefined) {
      throw new ModelError("A QuickConnectSecret always holds its value");
    }
    return held;
  }

  equals(other: unknown): boolean {
    return (
      other instanceof QuickConnectSecret &&
      constantTimeEquals(
        SECRET_VALUES.get(other) ?? "",
        SECRET_VALUES.get(this) ?? "",
      )
    );
  }

  hashCode(): number {
    const held = SECRET_VALUES.get(this);
    return stringHash(held === undefined ? "" : held) ^ HASH_SALT;
  }

  toString(): string {
    return "QuickConnectSecret(***)";
  }

  toJSON(): string {
    return "QuickConnectSecret(***)";
  }
}
