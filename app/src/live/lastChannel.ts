// The channel the viewer last watched, kept so the next launch opens on it (the reference's `LastChannelStore` and
// `FileLastChannelStore`, F1.4 S1.4.2). What is kept: the channel's planner id on one line and, when the save had one, its
// number on a second line (so a channel that has since left the lineup can still be given a neighbour, #562). One record
// per server and signed-in user, in the device's plain key-value store, under the key KEY_PREFIX + server + "." + user
// (the two planner ids, as the viewer's channel choices are keyed, `channels/choicesStore.ts`). Never a token, a name, a
// title, an address or a URL. Sign-out leaves the record (it holds a channel id and nothing else; the reference does too).
// Faults are `null` and `false`, never an exception, and nothing is logged here. No React or Vega imports.
import type { ChannelDay } from "@stationbreak/core/src/engine/lineup/channelDays";
import { channelNumber } from "@stationbreak/core/src/engine/lineup/lineup";
import { plannerKey } from "../channels/choicesStore";
import { flipEntries } from "./onAir";
import { DEVICE_STORE } from "../storage/deviceStore";
import type { KeyValueStore } from "../storage/keyValueStore";

const KEY_PREFIX = "stationbreak.lastchannel.v1.";

// The reference reads a longer id as absent (a damaged file), and so do we.
const MAX_ID_LENGTH = 256;

/** The last channel: its planner id, and the number it had when it was saved (null when the save had none). */
export interface SavedChannel {
  readonly id: string;
  readonly number: number | null;
}

/** What the live screen is given: the saved channel of one server and user, read and written through the store. */
export interface LastChannelKeeper {
  read(): Promise<SavedChannel | null>;
  write(channel: SavedChannel): Promise<boolean>;
}

/** The store key for `server` and `user`, or null when either is not a planner id. */
export function lastChannelKey(server: string, user: string): string | null {
  return plannerKey(KEY_PREFIX, server, user);
}

/** The record text: the id, then on a second line the number when there is one. */
export function encodeSaved(channel: SavedChannel): string {
  return channel.number === null
    ? channel.id
    : `${channel.id}\n${String(channel.number)}`;
}

/** The saved channel in `text`, or null when there is none or its id is blank or implausibly long. */
export function decodeSaved(text: string | null): SavedChannel | null {
  if (text === null) return null;
  const lines = text.split("\n");
  const id = lines[0].trim();
  if (id === "" || id.length > MAX_ID_LENGTH) return null;
  const second = (lines[1] ?? "").trim();
  const number = /^[0-9]{1,9}$/.test(second) ? Number(second) : null;
  return { id, number };
}

/** The saved last channel of a server and user, in a key-value store. */
export class LastChannelStore {
  constructor(private readonly store: KeyValueStore = DEVICE_STORE) {}

  /** The saved channel; null when there is none, the ids have no key, the record is damaged or the read fails. */
  async read(server: string, user: string): Promise<SavedChannel | null> {
    const key = lastChannelKey(server, user);
    if (key === null) return null;
    try {
      return decodeSaved(await this.store.getItem(key));
    } catch {
      return null;
    }
  }

  /** Keeps `channel`; false when the ids have no key, the id cannot be one line, or the write fails. */
  async write(
    server: string,
    user: string,
    channel: SavedChannel,
  ): Promise<boolean> {
    const key = lastChannelKey(server, user);
    if (key === null) return false;
    if (
      channel.id.trim() === "" ||
      channel.id.length > MAX_ID_LENGTH ||
      /[\r\n]/.test(channel.id)
    ) {
      return false;
    }
    try {
      await this.store.setItem(key, encodeSaved(channel));
      return true;
    } catch {
      return false;
    }
  }
}

/**
 * A keeper for one server and user over `store`: reads through it, and writes ONE AT A TIME with the latest winning. A write
 * that is asked for while another is in flight waits in a single slot (a newer one replaces it), because the platform's store
 * can finish two writes out of order, which would leave the older channel as the last one. Every caller waiting gets the
 * result of the last write made. A failed write does not stop the next one. The server and user are fixed for the keeper;
 * a lineup gets its own.
 */
export function lastChannelKeeper(
  store: LastChannelStore,
  server: string,
  user: string,
): LastChannelKeeper {
  let slot: SavedChannel | null = null;
  let running: Promise<boolean> | null = null;
  const drain = async (): Promise<boolean> => {
    let ok = false;
    try {
      while (slot !== null) {
        const next = slot;
        slot = null;
        ok = await store.write(server, user, next);
      }
    } finally {
      running = null;
    }
    return ok;
  };
  return {
    read: () => store.read(server, user),
    write: (channel) => {
      slot = channel;
      running ??= drain();
      return running;
    },
  };
}

/**
 * The channel number the screen opens on (the reference's `LiveChannel.choose` and `neighbourOfGone`): the saved channel
 * while the lineup has it (found by id, whatever its number is now); else, when it has left, the next higher number than
 * the one the lineup still lists for it (a channel switched off or hidden), else the number saved with it, else the next
 * lower; else the first channel. Null when no channel can be flipped to.
 */
export function openChannelFor(
  days: readonly ChannelDay[],
  saved: SavedChannel | null,
): number | null {
  const flippable = flipEntries(days);
  if (flippable.length === 0) return null;
  const first = flippable[0].number;
  if (saved === null) return first;
  const kept = flippable.find((e) => e.id === saved.id);
  if (kept !== undefined) return kept.number;
  const listed = days.find((d) => d.channel.id.value === saved.id);
  const was =
    (listed === undefined ? null : channelNumber(listed.channel)) ??
    saved.number;
  if (was === null) return first;
  const next = flippable.find((e) => e.number > was);
  if (next !== undefined) return next.number;
  const before = [...flippable].reverse().find((e) => e.number < was);
  return before === undefined ? first : before.number;
}
