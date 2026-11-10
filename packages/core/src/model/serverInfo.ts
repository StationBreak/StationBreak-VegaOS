// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { ServerId } from "./ids";
import { ModelError } from "./types";

const HEX_DIGITS = "0123456789";
const MAX_PART_DIGITS = 9;

/**
 * A server's `major.minor.patch`. Anything after the third number (a build suffix) is dropped. It prints as
 * `major.minor.patch`, so that a version reads the way the server's dashboard writes it, and it has no negative part.
 */
export class ServerVersion {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;

  constructor(major: number, minor: number, patch: number) {
    this.major = major;
    this.minor = minor;
    this.patch = patch;
    checkServerVersion(this);
  }

  toString(): string {
    return `${this.major}.${this.minor}.${this.patch}`;
  }
}

/** Throws [ModelError] with the Kotlin `init`'s reason when a part of the version is negative. */
export function checkServerVersion(version: ServerVersion): void {
  const { major, minor, patch } = version;
  if (!(major >= 0 && minor >= 0 && patch >= 0)) {
    throw new ModelError("A version has no negative part");
  }
}

/** A checked [ServerVersion] from its three parts. */
export function serverVersion(
  major: number,
  minor: number,
  patch: number,
): ServerVersion {
  return new ServerVersion(major, minor, patch);
}

/** The natural order of two versions: by major, then minor, then patch. Negative when `a` comes first. */
export function compareServerVersion(
  a: ServerVersion,
  b: ServerVersion,
): number {
  if (a.major !== b.major) return a.major < b.major ? -1 : 1;
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1;
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1;
  return 0;
}

const VERSION_PATTERN =
  /^([0-9]{1,9})(?:\.([0-9]{1,9}))?(?:\.([0-9]{1,9}))?(?:\.[0-9]{1,9})?(?:[-+].*)?$/;

/** The version in [text], or null when it doesn't start with a number. */
export function parseServerVersion(text: string): ServerVersion | null {
  const trimmed = text.trim();
  const match = VERSION_PATTERN.exec(trimmed);
  if (match === null || match[0].length !== trimmed.length) return null;
  const majorText = match[1] ?? "";
  const minorText = match[2];
  const patchText = match[3];
  const major = Number.parseInt(majorText, 10);
  const minor = minorText === undefined ? 0 : Number.parseInt(minorText, 10);
  const patch = patchText === undefined ? 0 : Number.parseInt(patchText, 10);
  return serverVersion(major, minor, patch);
}

/** What a media server says about itself. */
export interface ServerInfo {
  readonly name: string;
  readonly id: ServerId;
  readonly version: ServerVersion;
}

/** A [ServerInfo] from its three parts (the Kotlin constructor; the class has no `require`, so there is no check). */
export function serverInfo(
  name: string,
  id: ServerId,
  version: ServerVersion,
): ServerInfo {
  return { name, id, version };
}
