// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { DEVICE_STORE, type KeyValueStore } from "../storage/deviceStore";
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
// Failures are never loud, and never read as "nothing stored": a record that is not there, or whose text does not decode,
// is no choices; a READ the store fails is a rejection (what is stored is unknown, and a save would overwrite it: the plan
// catches it and uses the planner's own lineup, the Channels screen refuses to store, #119); a write or a removal that
// fails answers false, and the Channels screen shows that it could not be saved (ChannelsRoute.tsx: the change still
// applies to the lineup on screen).

const KEY_PREFIX = "stationbreak.channels.v1.";

// A server or user ID as the planner uses it: 32 lower-case hex digits. Anything else gets no key, so no entry.
const PLANNER_ID = /^[0-9a-f]{32}$/;

/** The store key `prefix` + `server` + `user`, or null when either is not a planner ID. One rule for every per-account record. */
export function plannerKey(
  prefix: string,
  server: string,
  user: string,
): string | null {
  if (!PLANNER_ID.test(server) || !PLANNER_ID.test(user)) return null;
  return `${prefix}${server}.${user}`;
}

/** The store key for `server` and `user`, or null when either is not a planner ID. */
export function choicesKey(server: string, user: string): string | null {
  return plannerKey(KEY_PREFIX, server, user);
}

/** The viewer's choices for one server and user, read, written and forgotten through a key-value store. */
export class ChoicesStore {
  constructor(private readonly store: KeyValueStore = DEVICE_STORE) {}

  /**
   * The stored choices: none when there are none or the text does not decode (a record that is not there, or damaged). A
   * read the store FAILS is a rejection, not "none": what is stored is then unknown, and a save would overwrite it
   * (#119). Callers that can take no choices (the plan) catch it; the Channels screen refuses to store instead.
   */
  async read(server: string, user: string): Promise<ViewerChoices> {
    const key = choicesKey(server, user);
    if (key === null) return [];
    return decodeChoices(await this.store.getItem(key));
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
