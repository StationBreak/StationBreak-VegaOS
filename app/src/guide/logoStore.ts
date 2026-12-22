// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { fnv1a64, type KeyValuePort } from "@stationbreak/core";
import { base64FromBytes, bytesFromBase64 } from "../keystore/blobCodec";

// The guide's logos kept between starts (Fire `FileLogoStore` under `LogoCache`): 30 MB, the least recently used going first, one
// account's at a time. Over the two-slot file store the lineup uses (lineup/deviceLineups.ts wires it), so a torn write reads as a miss. The
// file port cannot list a directory, so an index names what is kept; it is written before a logo and after a removal, so no file
// is ever left that the index does not name. File names and the account in the index are hashes: no address, user or item id.
// Nothing here throws: a read that fails is a miss and a write that fails is not kept.
// shortcut: an index torn in both slots orphans its files; list the directory (`getEntries`) if a device ever shows that.

/** Fire `FileLogoStore.DEFAULT_MAX_BYTES`, counted over the stored (base64) text. */
export const LOGO_STORE_MAX = 30 * 1024 * 1024;

const INDEX = "stationbreak.logos.v1";
const PREFIX = "stationbreak.logo.v1.";
const NAME = /^[0-9a-f]{16}$/;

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
  const removeAll = async (): Promise<void> => {
    const index = await readIndex();
    for (const [name] of index?.entries ?? []) {
      await kv.removeItem(PREFIX + name);
    }
    await kv.removeItem(INDEX);
  };
  // The index of `account`: another account's logos are removed first.
  const indexFor = async (account: string): Promise<Index> => {
    const index = await readIndex();
    if (index?.account === account) return index;
    if (index !== null) await removeAll();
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
    clear: () => inOrder(removeAll, undefined),
  };
}
