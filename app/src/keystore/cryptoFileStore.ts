// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/* global TextEncoder */
import {
  decodeUtf8Strict,
  SECRET_STORE_FAILURE,
  secretStoreSuccess,
  type SecretStore,
  type SecretStoreResult,
} from "@stationbreak/core";
import type { KeyValueStore } from "../storage/deviceStore";
import {
  aad,
  base64FromBytes,
  bytesFromBase64,
  decodeBlob,
  encodeBlob,
  IV_LENGTH,
  SESSION_STORAGE_KEY,
  storageKeyFor,
  TAG_LENGTH,
} from "./blobCodec";

// The second SecretStore backend (issue #60, docs/design/secret-store.md §4b): AES-256-GCM through Amazon's keplercrypto,
// the sealed blob and its key kept in the app's /data folder (Amazon's documented approach: forum t/29745). It is used
// when the native keystore is not (no module, or no usable private keystore: NotSupportedError on the stick).
//
// HONEST LIMIT: the key is stored next to the blob, in the same app-private folder. That is obfuscation against a casual
// read of the file (a backup, a support dump, a log), NOT a hardware-backed store: anyone who can read the app's /data
// folder reads both. The threat model is in the design doc.
//
// It fails closed. No call throws; every fault is `SECRET_STORE_FAILURE`, which callers read as signed out. A blob that
// does not parse, or whose tag does not authenticate, is wiped. The nonce comes from keplercrypto's own random source and
// from nowhere else (never `Math.random`): if that is unavailable, throws or gives the wrong thing, nothing is sealed. A
// fresh key and a fresh nonce are made for every save, so no key ever seals twice. Nothing is logged here.

/**
 * The cryptography this store needs, as bytes. The real one is `keplerCryptoPorts.ts`; tests pass a fake. Every method may
 * reject or throw; none may return a value it did not get from the platform.
 */
export interface CryptoPort {
  /** `length` random bytes from the platform's secure source. */
  randomBytes(length: number): Promise<Uint8Array>;
  /** The raw bytes of a newly generated AES-256 key. */
  generateKey(): Promise<Uint8Array>;
  /** AES-256-GCM: `plain` under `key` and `nonce`, binding `aad`; the result is the ciphertext with its tag. */
  encrypt(
    key: Uint8Array,
    nonce: Uint8Array,
    aad: Uint8Array,
    plain: Uint8Array,
  ): Promise<Uint8Array>;
  /** The inverse. Rejects with `AuthenticationFailed` when the data does not authenticate, and with anything else for any other fault. */
  decrypt(
    key: Uint8Array,
    nonce: Uint8Array,
    aad: Uint8Array,
    sealed: Uint8Array,
  ): Promise<Uint8Array>;
}

/**
 * What `CryptoPort.decrypt` rejects with when the data did not authenticate (the tag, the key or the additional data is
 * wrong): the one fault that proves a record is damaged. Every other rejection (a key that would not import, a builder that
 * would not build, a platform hiccup) proves nothing, so the store keeps the record and fails that call.
 */
export class AuthenticationFailed extends Error {
  constructor() {
    super("authentication failed");
  }
}

/** The files this store needs: text files by absolute path. The real one is `keplerCryptoPorts.ts`. */
export interface FilePort {
  exists(path: string): Promise<boolean>;
  read(path: string): Promise<string>;
  /** Replaces the file's whole content; it need not be atomic (see the two slots below). */
  write(path: string, text: string): Promise<void>;
  remove(path: string): Promise<void>;
}

const KEY_LENGTH = 32;
const RECORD_VERSION = 1;
const DATA_DIR = "/data";

// The File System API has no rename, so a write cannot be made atomic by "write a temp file and rename it". The equivalent
// is two slots: a save writes the slot that does NOT hold the current record (the newest one that authenticates), reads it
// back, and only then removes the old one, so at every moment at least one whole record exists. A load takes the whole
// record with the higher sequence number that authenticates. The invariant the 12-byte-nonce check relies on (the platform's
// own iv size is not compared, #262): every save makes a FRESH key, so a key never meets two nonces.
// A slot that does not parse or authenticate (a torn write) is wiped; if no whole record remains the result is signed out.
const SLOTS = ["a", "b"] as const;
type Slot = (typeof SLOTS)[number];
export const pathOf = (storageKey: string, slot: Slot): string =>
  `${DATA_DIR}/${storageKey}.${slot}`;

/** What one slot's file holds: strict JSON, exactly these keys. */
interface RecordFile {
  readonly v: number;
  readonly n: number;
  readonly k: string;
  readonly b: string;
}

function encodeRecord(n: number, key: Uint8Array, blob: Uint8Array): string {
  return JSON.stringify({
    v: RECORD_VERSION,
    n,
    k: base64FromBytes(key),
    b: base64FromBytes(blob),
  } satisfies RecordFile);
}

interface Parsed {
  readonly n: number;
  readonly key: Uint8Array;
  readonly iv: Uint8Array;
  readonly sealed: Uint8Array;
}

/** The record in `text`, or null for anything this version did not write. Strict: types, key set, lengths. */
function parseRecord(text: string): Parsed | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const keys = Object.keys(value).sort();
  if (keys.join(",") !== "b,k,n,v") return null;
  const r = value as Record<string, unknown>;
  if (r.v !== RECORD_VERSION) return null;
  if (!Number.isSafeInteger(r.n) || (r.n as number) < 1) return null;
  if (typeof r.k !== "string" || typeof r.b !== "string") return null;
  const key = bytesFromBase64(r.k);
  const blob = bytesFromBase64(r.b);
  if (key === null || key.length !== KEY_LENGTH || blob === null) return null;
  const decoded = decodeBlob(blob);
  if (decoded === null) return null;
  return {
    n: r.n as number,
    key,
    iv: decoded.iv,
    sealed: decoded.ciphertext,
  };
}

/** Random bytes that are what was asked for: exactly `length` integers 0..255. Anything else is no nonce. */
function checkedBytes(values: Uint8Array, length: number): Uint8Array | null {
  if (!(values instanceof Uint8Array) || values.length !== length) return null;
  return values;
}

type SlotRead =
  | { readonly kind: "absent" }
  | { readonly kind: "unreadable" }
  | { readonly kind: "corrupt" }
  | { readonly kind: "whole"; readonly record: Parsed; readonly text: string };

/** How many nonces this process remembers having sealed with (a broken random source repeats itself, soon). */
const NONCE_MEMORY = 256;

export class CryptoFileSessionStore implements SecretStore {
  // Every nonce this process has sealed with, newest last. A fresh key is made for every save, so a repeat could not
  // break a key; it still means the random source is broken (a constant, say), and nothing is sealed from one.
  private readonly usedNonces = new Set<string>();

  /**
   * `legacy`, when given, is the device's key-value store: an explicit save or clear also removes the blob an earlier
   * launch's native keystore left there (it needs no key), so an older session cannot come back.
   */
  constructor(
    private readonly crypto: CryptoPort,
    private readonly files: FilePort,
    private readonly legacy: KeyValueStore | null = null,
  ) {}

  async save(key: string, value: string): Promise<SecretStoreResult<void>> {
    const storageKey = storageKeyFor(key);
    if (storageKey === null) return SECRET_STORE_FAILURE;
    const plain = new TextEncoder().encode(value);
    try {
      // An older session left by the native keystore's store goes first, as it does in the store that keeps nothing.
      await this.removeLegacy(storageKey);
      return await this.seal(key, storageKey, plain);
    } catch {
      return SECRET_STORE_FAILURE;
    } finally {
      plain.fill(0);
    }
  }

  async load(key: string): Promise<SecretStoreResult<string | null>> {
    const storageKey = storageKeyFor(key);
    if (storageKey === null) return SECRET_STORE_FAILURE;
    let best: { n: number; slot: Slot; plain: Uint8Array } | null = null;
    try {
      const reads = await Promise.all(
        SLOTS.map((slot) => this.readSlot(pathOf(storageKey, slot))),
      );
      // A read the platform failed decides nothing: nothing is wiped, and this call fails.
      if (reads.some((read) => read.kind === "unreadable")) {
        return SECRET_STORE_FAILURE;
      }
      const damaged: Slot[] = [];
      for (let i = 0; i < SLOTS.length; i++) {
        const read = reads[i];
        if (read.kind === "absent") continue;
        if (read.kind === "corrupt") {
          damaged.push(SLOTS[i]);
          continue;
        }
        if (read.kind !== "whole") continue;
        const opened = await this.open(key, read.record);
        if (opened === "unreadable") {
          // Not proof of damage (a key that would not import, a platform hiccup): this call fails, nothing is wiped.
          return SECRET_STORE_FAILURE;
        }
        if (opened === "damaged") {
          damaged.push(SLOTS[i]);
        } else if (best === null || read.record.n > best.n) {
          best?.plain.fill(0);
          best = { n: read.record.n, slot: SLOTS[i], plain: opened };
        } else {
          opened.fill(0);
        }
      }
      // Only a slot that does not parse, or whose data does not authenticate, is wiped.
      for (const slot of damaged) {
        await this.files
          .remove(pathOf(storageKey, slot))
          .catch(() => undefined);
      }
      if (best === null) {
        return damaged.length > 0
          ? SECRET_STORE_FAILURE
          : secretStoreSuccess(null);
      }
      const text = decodeUtf8Strict(best.plain);
      if (text === null) {
        // The value is not text: that slot is damaged (it authenticated, so it is ours, but nothing can read it). Only it goes.
        await this.files
          .remove(pathOf(storageKey, best.slot))
          .catch(() => undefined);
        return SECRET_STORE_FAILURE;
      }
      return secretStoreSuccess(text);
    } catch {
      return SECRET_STORE_FAILURE;
    } finally {
      best?.plain.fill(0);
    }
  }

  /** Removes both slots (the key goes with them), the older record first; a slot that will not go fails the clear. */
  async clear(key: string): Promise<SecretStoreResult<void>> {
    const storageKey = storageKeyFor(key);
    if (storageKey === null) return SECRET_STORE_FAILURE;
    // Both go, and either failing is a failed clear: an older session left in the key-value store could come back.
    const legacyGone = await this.removeLegacy(storageKey);
    const slotsGone = await this.wipe(storageKey);
    return legacyGone && slotsGone
      ? secretStoreSuccess(undefined)
      : SECRET_STORE_FAILURE;
  }

  /**
   * Removes both slots although a slot could not be read, for a record that cannot be revoked anyway (an unreadable
   * leftover of an earlier launch, decision #262: wiped once, unrevoked). Unlike `clear` it does not stop at an unreadable
   * slot, and it has no "newest record survives" guarantee: nothing here can revoke what it removes, and what stays when a
   * slot will not go is reported (false). Never used on the session this launch holds.
   */
  async discard(key: string): Promise<boolean> {
    const storageKey = storageKeyFor(key);
    if (storageKey === null) return false;
    let all = true;
    for (const slot of SLOTS) {
      const path = pathOf(storageKey, slot);
      try {
        await this.removeIfThere(path);
        if (await this.files.exists(path)) all = false;
      } catch {
        all = false;
      }
    }
    return all;
  }

  // A constant: nothing about the contents may reach a log through this.
  toString(): string {
    return "CryptoFileSessionStore";
  }

  private async seal(
    key: string,
    storageKey: string,
    plain: Uint8Array,
  ): Promise<SecretStoreResult<void>> {
    const nonce = checkedBytes(
      await this.crypto.randomBytes(IV_LENGTH),
      IV_LENGTH,
    );
    if (nonce === null || !this.firstUse(nonce)) return SECRET_STORE_FAILURE;
    const raw = checkedBytes(await this.crypto.generateKey(), KEY_LENGTH);
    if (raw === null) return SECRET_STORE_FAILURE;
    try {
      return await this.sealWith(key, storageKey, plain, nonce, raw);
    } finally {
      raw.fill(0);
    }
  }

  private async sealWith(
    key: string,
    storageKey: string,
    plain: Uint8Array,
    nonce: Uint8Array,
    raw: Uint8Array,
  ): Promise<SecretStoreResult<void>> {
    const sealed = await this.crypto.encrypt(raw, nonce, aad(key), plain);
    // GCM's output is the ciphertext, as long as the plaintext, with the tag after it. Anything else is not what the
    // platform was asked for (a missing tag, say), and nothing is stored from it.
    if (
      !(sealed instanceof Uint8Array) ||
      sealed.length !== plain.length + TAG_LENGTH
    ) {
      return SECRET_STORE_FAILURE;
    }
    // Which slot holds the current record, and what comes next. A read the platform failed means the state is unknown. The
    // current record is the one with the highest sequence number that AUTHENTICATES (opened as a load opens it): a slot that
    // merely parses, a forged or damaged one, is never taken for it, so the slot written below is never the only good one.
    const reads = await Promise.all(
      SLOTS.map((slot) => this.readSlot(pathOf(storageKey, slot))),
    );
    if (reads.some((read) => read.kind === "unreadable")) {
      return SECRET_STORE_FAILURE;
    }
    let current: { slot: Slot; n: number } | null = null;
    for (let i = 0; i < SLOTS.length; i++) {
      const read = reads[i];
      if (read.kind !== "whole") continue;
      const opened = await this.open(key, read.record);
      if (opened === "unreadable") return SECRET_STORE_FAILURE;
      if (opened === "damaged") continue;
      opened.fill(0);
      if (current === null || read.record.n > current.n) {
        current = { slot: SLOTS[i], n: read.record.n };
      }
    }
    const target: Slot = current === null || current.slot === "b" ? "a" : "b";
    const text = encodeRecord(
      current === null ? 1 : current.n + 1,
      raw,
      encodeBlob(nonce, sealed),
    );
    const targetPath = pathOf(storageKey, target);
    try {
      await this.removeIfThere(targetPath);
      await this.files.write(targetPath, text);
      // Read it back: a short or failed write is never taken for a saved session.
      const readBack = await this.files.read(targetPath);
      const parsed = readBack === text ? parseRecord(readBack) : null;
      // And open it once, as a load would: only a record that gives the plaintext back replaces the old one.
      const opened = parsed === null ? null : await this.open(key, parsed);
      const same =
        opened !== null &&
        opened !== "damaged" &&
        opened !== "unreadable" &&
        sameBytes(opened, plain);
      if (opened !== null && typeof opened !== "string") opened.fill(0);
      if (!same) throw new Error("not stored");
    } catch {
      await this.files.remove(targetPath).catch(() => undefined);
      return SECRET_STORE_FAILURE;
    }
    // Only now does the old record go (a whole record has existed at every step). An old record that cannot be removed
    // stays; the load takes the higher sequence number.
    if (current !== null) {
      await this.removeIfThere(
        pathOf(storageKey, current.slot === "a" ? "a" : "b"),
      ).catch(() => undefined);
    }
    return secretStoreSuccess(undefined);
  }

  /** Records `nonce` as used; false when it has been used before. */
  private firstUse(nonce: Uint8Array): boolean {
    const id = base64FromBytes(nonce);
    if (this.usedNonces.has(id)) return false;
    this.usedNonces.add(id);
    if (this.usedNonces.size > NONCE_MEMORY) {
      const oldest = this.usedNonces.values().next().value;
      if (oldest !== undefined) this.usedNonces.delete(oldest);
    }
    return true;
  }

  /**
   * The plaintext of `record`, `"damaged"` when its data does not authenticate, or `"unreadable"` for any other fault (which
   * proves nothing about the record).
   */
  private async open(
    key: string,
    record: Parsed,
  ): Promise<Uint8Array | "damaged" | "unreadable"> {
    try {
      return await this.crypto.decrypt(
        record.key,
        record.iv,
        aad(key),
        record.sealed,
      );
    } catch (rejection) {
      return rejection instanceof AuthenticationFailed
        ? "damaged"
        : "unreadable";
    }
  }

  private async readSlot(path: string): Promise<SlotRead> {
    try {
      if (!(await this.files.exists(path))) return { kind: "absent" };
      const text = await this.files.read(path);
      const record = parseRecord(text);
      return record === null
        ? { kind: "corrupt" }
        : { kind: "whole", record, text };
    } catch {
      return { kind: "unreadable" };
    }
  }

  private async removeIfThere(path: string): Promise<void> {
    if (await this.files.exists(path)) await this.files.remove(path);
  }

  /**
   * True when both slots are gone. A slot the platform cannot read may hold the newest record, so if any slot is unreadable
   * nothing is removed and the clear fails. Otherwise the slot with the LOWER sequence number goes first (one that does
   * not parse counts as lowest), and the wipe ends, failing the clear, at the first slot that will not go or that is
   * still there after its remove reported success. So what can survive is always the newest record, the one the sign-out
   * read and revoked as the previous session, never an older token nobody revoked. (A write cannot replace a file on the
   * stick, so there is no blanking of a slot that will not go: a failed clear reports it and the record stays.)
   */
  private async wipe(storageKey: string): Promise<boolean> {
    const slots = await Promise.all(
      SLOTS.map(async (slot) => ({
        slot,
        read: await this.readSlot(pathOf(storageKey, slot)),
      })),
    );
    if (slots.some(({ read }) => read.kind === "unreadable")) return false;
    const ordered = slots
      .map(({ slot, read }) => ({
        slot,
        n: read.kind === "whole" ? read.record.n : -1,
      }))
      .sort((x, y) => x.n - y.n);
    for (const { slot } of ordered) {
      const path = pathOf(storageKey, slot);
      try {
        await this.removeIfThere(path);
        // A remove that reported success but left the file is a failed remove.
        if (await this.files.exists(path)) return false;
      } catch {
        return false;
      }
    }
    return true;
  }

  /** True when there is nothing left in the key-value store (or it has no blob here to remove). */
  private async removeLegacy(storageKey: string): Promise<boolean> {
    if (this.legacy === null) return true;
    // The same constant the native keystore's store uses: the blob an earlier launch may have left.
    if (storageKey !== SESSION_STORAGE_KEY) return true;
    try {
      await this.legacy.removeItem(storageKey);
      return true;
    } catch {
      return false;
    }
  }
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}
