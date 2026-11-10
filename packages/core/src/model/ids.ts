// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { concealClass, concealFields } from "./concealed";
import { ModelError } from "./types";

/** Kotlin's `Char.isWhitespace`, spelled as `secrets.ts` spells it: "blank" means what it means to Kotlin, never what
 * JavaScript's `trim` means. */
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

/**
 * Kotlin's `CharSequence.isBlank`. It lives here because the model IDs are the first thing that needs it and
 * `channelId.ts` imports it, so "blank" means one thing across the model (`secrets.ts` keeps its own private copy).
 */
export function isBlank(text: string): boolean {
  for (let index = 0; index < text.length; index++) {
    if (!isWhitespace(text.charCodeAt(index))) return false;
  }
  return true;
}

/**
 * Identifies a media server (Jellyfin's `Id` from the public system info). Never blank. `idKind` keeps the four ID
 * kinds apart: a `ServerId("abc")` is never a `UserId("abc")`, whatever their texts.
 */
export interface ServerId {
  readonly idKind: "ServerId";
  readonly value: string;
}

/** Throws [ModelError] with the Kotlin `init`'s reason when a server ID is blank. */
export function checkServerId(id: ServerId): void {
  if (isBlank(id.value)) throw new ModelError("A server ID can't be blank");
  if (!isValidItemId(id.value)) {
    throw new ModelError("A server ID holds a character that is not allowed");
  }
}

/** A checked [ServerId] from its text. */
export function serverId(value: string): ServerId {
  const id: ServerId = { idKind: "ServerId", value };
  checkServerId(id);
  return id;
}

/** Identifies a user on a media server. Never blank. */
export interface UserId {
  readonly idKind: "UserId";
  readonly value: string;
}

/** Throws [ModelError] with the Kotlin `init`'s reason when a user ID is blank. */
export function checkUserId(id: UserId): void {
  if (isBlank(id.value)) throw new ModelError("A user ID can't be blank");
  // A user ID goes into request paths (`/Users/{id}/...`): only the characters of an item ID, so it cannot hold a `/`,
  // `..`, `?` or `#`.
  if (!isValidItemId(id.value)) {
    throw new ModelError("A user ID holds a character that is not allowed");
  }
}

/** A checked [UserId] from its text. */
export function userId(value: string): UserId {
  const id: UserId = { idKind: "UserId", value };
  checkUserId(id);
  return id;
}

/** Only letters, digits, `-` and `_`, and at least one of them (Kotlin's `Regex("[A-Za-z0-9_-]+").matches(value)`). */
function isValidItemId(text: string): boolean {
  if (text.length === 0) return false;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    const allowed =
      (code >= 0x41 && code <= 0x5a) || // A-Z
      (code >= 0x61 && code <= 0x7a) || // a-z
      (code >= 0x30 && code <= 0x39) || // 0-9
      code === 0x2d || // '-'
      code === 0x5f; // '_'
    if (!allowed) return false;
  }
  return true;
}

/**
 * Identifies an item (a movie, a show, a library) on a media server. It goes into request paths, so it may hold only
 * letters, digits, `-` and `_`: Jellyfin's IDs are GUIDs, and anything else could change which endpoint a path means.
 */
export interface ItemId {
  readonly idKind: "ItemId";
  readonly value: string;
}

/** Throws [ModelError] with the Kotlin `init`'s reason when an item ID holds anything but letters, digits, `-` and `_`. */
export function checkItemId(id: ItemId): void {
  if (!isValidItemId(id.value)) {
    throw new ModelError("An item ID is letters, digits, '-' and '_' only");
  }
}

/** A checked [ItemId] from its text. */
export function itemId(value: string): ItemId {
  const id: ItemId = { idKind: "ItemId", value };
  checkItemId(id);
  return id;
}

/** Identifies one playable version of an item (a file). Never blank; it travels as a query value, so it is encoded. */
export interface MediaSourceId {
  readonly idKind: "MediaSourceId";
  readonly value: string;
}

/** Throws [ModelError] with the Kotlin `init`'s reason when a media source ID is blank. */
export function checkMediaSourceId(id: MediaSourceId): void {
  if (isBlank(id.value)) {
    throw new ModelError("A media source ID can't be blank");
  }
  // It travels in a query string: the item-ID characters only, so a missed encode cannot inject a parameter.
  if (!isValidItemId(id.value)) {
    throw new ModelError(
      "A media source ID holds a character that is not allowed",
    );
  }
}

/** A checked [MediaSourceId] from its text. */
export function mediaSourceId(value: string): MediaSourceId {
  const id: MediaSourceId = { idKind: "MediaSourceId", value };
  checkMediaSourceId(id);
  return id;
}

/**
 * Groups one playback's reports on the server. Never blank. Not a credential, but not printed either: `toString` and
 * `toJSON` give a fixed placeholder.
 */
export class PlaySessionId {
  readonly value: string;

  constructor(value: string) {
    this.value = value;
    checkPlaySessionId(this);
    concealFields(this);
  }

  toString(): string {
    return "PlaySessionId(***)";
  }

  toJSON(): string {
    return "PlaySessionId(***)";
  }
}

/** Throws [ModelError] with the Kotlin `init`'s reason when a play session ID is blank. */
export function checkPlaySessionId(id: PlaySessionId): void {
  if (!isBlank(id.value) && !isValidItemId(id.value)) {
    throw new ModelError(
      "A play session ID holds a character that is not allowed",
    );
  }
  if (isBlank(id.value))
    throw new ModelError("A play session ID can't be blank");
}

/** A checked [PlaySessionId] from its text. */
export function playSessionId(value: string): PlaySessionId {
  return new PlaySessionId(value);
}

concealClass(PlaySessionId.prototype);
