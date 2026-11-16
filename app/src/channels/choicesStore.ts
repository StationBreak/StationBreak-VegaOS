// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  decodeChoices,
  encodeChoices,
  type ViewerChoices,
} from "./viewerChoices";

// Where the viewer's channel choices (viewerChoices.ts) are kept on the device: the platform's unencrypted key-value
// store (Vega's system-deployed AsyncStorage), one entry per server and signed-in user. Owner decision 2026-11-16: the
// choices are not secret (which channels are on, their numbers, and the adult channel's consent), so plain app storage
// is fine; where the session token lives is a separate decision (#60), and nothing here touches the session.
//
// Every failure is quiet and safe: a read that fails, or finds text that does not decode, is no choices (the planner's
// own lineup); a write or a removal that fails says so, and the Channels screen shows that it could not be saved
// (ChannelsRoute.tsx: the change still applies to the lineup on screen).

/** The slice of a key-value store this file uses. AsyncStorage is one; tests pass a fake. */
export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

const KEY_PREFIX = "stationbreak.channels.v1.";

// A server or user ID as the planner uses it: 32 lower-case hex digits. Anything else gets no key, so no entry.
const PLANNER_ID = /^[0-9a-f]{32}$/;

/** The store key for `server` and `user`, or null when either is not a planner ID. */
export function choicesKey(server: string, user: string): string | null {
  if (!PLANNER_ID.test(server) || !PLANNER_ID.test(user)) return null;
  return `${KEY_PREFIX}${server}.${user}`;
}

/** The viewer's choices for one server and user, read, written and forgotten through a key-value store. */
export class ChoicesStore {
  constructor(
    private readonly store: KeyValueStore = AsyncStorage as KeyValueStore,
  ) {}

  /** The stored choices, or none when there are none, the read fails or the text does not decode. Never throws. */
  async read(server: string, user: string): Promise<ViewerChoices> {
    const key = choicesKey(server, user);
    if (key === null) return [];
    try {
      return decodeChoices(await this.store.getItem(key));
    } catch {
      return [];
    }
  }

  /** Stores `choices`; false when they cannot be encoded or the write fails. Never throws. */
  async write(
    server: string,
    user: string,
    choices: ViewerChoices,
  ): Promise<boolean> {
    const key = choicesKey(server, user);
    if (key === null) return false;
    let text: string;
    try {
      text = encodeChoices(choices);
    } catch {
      return false;
    }
    try {
      await this.store.setItem(key, text);
      return true;
    } catch {
      return false;
    }
  }

  /** Forgets the choices (Reset channels); false when the removal fails. Never throws. */
  async forget(server: string, user: string): Promise<boolean> {
    const key = choicesKey(server, user);
    if (key === null) return false;
    try {
      await this.store.removeItem(key);
      return true;
    } catch {
      return false;
    }
  }
}
