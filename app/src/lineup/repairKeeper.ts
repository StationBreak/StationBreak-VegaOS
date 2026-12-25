// The repaired days kept between starts (Fire keeps them in its lineup file's `repairs`; Vega's lineup codec does not
// port that key, so they have their own): one key, for the one signed-in account, over the store the lineup uses. A device
// with no file system keeps them for this run only. Nothing here throws. The titles are not logged.
import type { KeyValuePort } from "@stationbreak/core";

const KEY = "stationbreak.repairs.v1";

export class RepairKeeper {
  constructor(private readonly kv: KeyValuePort) {}

  /** The text kept, or null when there is none or it cannot be read. */
  async read(): Promise<string | null> {
    try {
      return await this.kv.getItem(KEY);
    } catch {
      return null;
    }
  }

  /** Keeps `text`, or nothing for null. */
  async write(text: string | null): Promise<void> {
    try {
      if (text === null) await this.kv.removeItem(KEY);
      else await this.kv.setItem(KEY, text);
    } catch {
      // Not kept: the next start builds today again.
    }
  }
}

/** A store for a device with no file system: kept while the app runs. */
export function memoryStore(): KeyValuePort {
  const held = new Map<string, string>();
  return {
    getItem: async (key) => held.get(key) ?? null,
    setItem: async (key, value) => void held.set(key, value),
    removeItem: async (key) => void held.delete(key),
  };
}
