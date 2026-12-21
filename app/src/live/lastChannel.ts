// The channel the viewer last watched, kept so the next launch opens on it (the reference's `LastChannelStore` and
// `FileLastChannelStore`, F1.4 S1.4.2). What is kept: the channel's planner id on one line and, when the save had one, its
// number on a second line (so a channel that has since left the lineup can still be given a neighbour, #562). One record
// per server and signed-in user, in the device's plain key-value store, under the key KEY_PREFIX + server + "." + user
// (the two planner ids, as the viewer's channel choices are keyed, `storage/plannerKey.ts`; the codec is lastChannelCodec.ts). Never a token, a name, a
// title, an address or a URL. Sign-out leaves the record (it holds a channel id and nothing else; the reference does too).
// Faults are `null` and `false`, never an exception, and nothing is logged here. No React or Vega imports.
import {
  lastChannelKey,
  encodeSaved,
  decodeSaved,
  MAX_ID_LENGTH,
} from "./lastChannelCodec";
import type { SavedChannel } from "./lastChannelCodec";
import type { KeyValueStore } from "../storage/keyValueStore";

/** What the live screen is given: the saved channel of one server and user, read and written through the store. */
export interface LastChannelKeeper {
  read(): Promise<SavedChannel | null>;
  write(channel: SavedChannel): Promise<boolean>;
}

/** The saved last channel of a server and user, in a key-value store. */
export class LastChannelStore {
  constructor(private readonly store: KeyValueStore) {}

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
