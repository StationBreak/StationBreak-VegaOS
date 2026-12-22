// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { fnv1a64, type KeyValuePort } from "@stationbreak/core";
import { base64FromBytes, bytesFromBase64 } from "../keystore/blobCodec";

// The guide's logos kept between starts (Fire `FileLogoStore` under `LogoCache`): 30 MB, the least recently used going first, one
// account's at a time. Over the two-slot file store the lineup uses (lineup/deviceLineups.ts wires it), so a torn write reads as a
// miss. An index names what is kept; it is written before a logo and after a removal. A power cut can still roll the index back
// and leave a logo it does not name, so a clear also removes every logo key `listKeys` finds. File names and the account in the
// index are hashes: no address, user or item id. Nothing here throws: a read that fails is a miss and a write that fails is not
// kept.

/** Fire `FileLogoStore.DEFAULT_MAX_BYTES`, counted over the stored (base64) text. */
export const LOGO_STORE_MAX = 30 * 1024 * 1024;

const INDEX = "stationbreak.logos.v1";
const PREFIX = "stationbreak.logo.v1.";
const NAME = /^[0-9a-f]{16}$/;
const LOGO_KEY = /^stationbreak\.logo\.v1\.[0-9a-f]{16}$/;

interface Index {
  readonly account: string;
  /** Name and stored size, least recently used first. */
  readonly entries: [string, number][];
}

export interface LogoStore {
  get(account: string, key: string): Promise<Uint8Array | null>;
  put(account: string, key: string, bytes: Uint8Array): Promise<void>;
  /** Removes every logo (a sign-out). */
  clear(): Promise<void>;
}

const hashed = (text: string): string =>
  fnv1a64(new TextEncoder().encode(text)).toString(16).padStart(16, "0");

function parseIndex(text: string | null): Index | null {
  try {
    const value = JSON.parse(text ?? "null") as Index | null;
    const valid =
      value !== null &&
      typeof value.account === "string" &&
      Array.isArray(value.entries) &&
      value.entries.every(
        (e) => Array.isArray(e) && NAME.test(e[0]) && e[1] >= 0,
      );
    return valid ? value : null;
  } catch {
    return null;
  }
}

export function createLogoStore(
  kv: KeyValuePort,
  maxSize: number = LOGO_STORE_MAX,
  /** The keys on the device, for the logos the index has lost. */
  listKeys: () => Promise<string[]> = async () => [],
): LogoStore {
  // One call at a time, so a sign-out's clear cannot interleave with a write (Fire's serial `disk` dispatcher).
  let tail: Promise<unknown> = Promise.resolve();
  const inOrder = <T>(call: () => Promise<T>, onFault: T): Promise<T> => {
    const done = tail.then(call).catch(() => onFault);
    tail = done;
    return done;
  };
  const readIndex = async (): Promise<Index | null> =>
    parseIndex(await kv.getItem(INDEX));
  const writeIndex = (index: Index): Promise<void> =>
    kv.setItem(INDEX, JSON.stringify(index));
  // Every logo the index names or the device lists. Each removal is tried; with any failed, or an index that could not be read,
  // the index stays, for the next try.
  const removeAll = async (): Promise<boolean> => {
    let all = true;
    const index = await readIndex().catch(() => {
      all = false;
      return null;
    });
    const listed = await listKeys().catch(() => []);
    const keys = new Set([
      ...(index?.entries ?? []).map(([name]) => PREFIX + name),
      ...listed.filter((key) => LOGO_KEY.test(key)),
    ]);
    for (const key of keys) {
      await kv.removeItem(key).catch(() => {
        all = false;
      });
    }
    if (all) await kv.removeItem(INDEX);
    return all;
  };
  // The index of `account`: another account's logos are removed first, and until they are nothing of this one is kept.
  const indexFor = async (account: string): Promise<Index> => {
    const index = await readIndex();
    if (index?.account === account) return index;
    if (index !== null && !(await removeAll())) throw new Error("not removed");
    return { account, entries: [] };
  };

  return {
    get: (account, key) =>
      inOrder(async () => {
        const index = await indexFor(hashed(account));
        const name = hashed(key);
        const at = index.entries.findIndex(([n]) => n === name);
        if (at < 0) return null;
        const text = await kv.getItem(PREFIX + name);
        const bytes = text === null ? null : bytesFromBase64(text);
        // A read counts as a use: eviction goes by this order.
        if (bytes !== null && at !== index.entries.length - 1) {
          index.entries.push(...index.entries.splice(at, 1));
          await writeIndex(index);
        }
        return bytes;
      }, null),
    put: (account, key, bytes) =>
      inOrder(async () => {
        const text = base64FromBytes(bytes);
        if (bytes.length === 0 || text.length > maxSize) return;
        const index = await indexFor(hashed(account));
        const name = hashed(key);
        const entries = index.entries.filter(([n]) => n !== name);
        entries.push([name, text.length]);
        let total = entries.reduce((sum, [, size]) => sum + size, 0);
        while (total > maxSize) {
          const [oldest, size] = entries.shift()!;
          await kv.removeItem(PREFIX + oldest);
          total -= size;
        }
        await writeIndex({ account: index.account, entries });
        await kv.setItem(PREFIX + name, text);
      }, undefined),
    clear: () =>
      inOrder(async () => {
        await removeAll();
      }, undefined),
  };
}
