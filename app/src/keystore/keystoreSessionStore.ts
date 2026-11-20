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
  storageKeyFor,
  TAG_LENGTH,
} from "./blobCodec";
import type { KeystoreCalls } from "./nativeKeystore";

/**
 * A `SecretStore` that seals each value with the native module's one non-exportable AES-256-GCM key and keeps the blob,
 * as base64, in the device's key-value store (reference `KeystoreSecretStore.kt`, ea9c698; docs/design/secret-store.md
 * §2). It fails closed: every fault returns failure, never throws, and never writes plaintext.
 *
 * A key-level fault (`keyMissing` on open, `keyInvalid`) deletes the key and the blob. A blob-level fault on load (a bad
 * header, base64 or UTF-8, or `badTag`) deletes the blob. Anything else is transient and deletes nothing. It logs and
 * traces nothing.
 *
 * It has no lock of its own: its one caller, `SessionRepository`, runs every call on one chain (design §2), and the
 * composition root hands this store to nothing else.
 */
export class KeystoreSessionStore implements SecretStore {
  constructor(
    private readonly calls: KeystoreCalls,
    private readonly kv: KeyValueStore,
  ) {}

  async save(key: string, value: string): Promise<SecretStoreResult<void>> {
    const storageKey = storageKeyFor(key);
    if (storageKey === null) return SECRET_STORE_FAILURE;
    const plain = new TextEncoder().encode(value);
    const plainB64 = base64FromBytes(plain);
    plain.fill(0);
    const sealed = await this.calls.seal(plainB64, base64FromBytes(aad(key)));
    if (sealed.kind === "error") {
      if (sealed.code === "keyInvalid") await this.wipeKeyAndBlob(storageKey);
      return SECRET_STORE_FAILURE;
    }
    const iv = bytesFromBase64(sealed.value.ivB64);
    const ciphertext = bytesFromBase64(sealed.value.ctB64);
    if (
      iv === null ||
      ciphertext === null ||
      iv.length !== IV_LENGTH ||
      ciphertext.length < TAG_LENGTH
    ) {
      return SECRET_STORE_FAILURE;
    }
    try {
      // A new key: a blob left over was made by a key that is gone, so it goes first (reference `save`).
      if (sealed.value.created) await this.kv.removeItem(storageKey);
      await this.kv.setItem(
        storageKey,
        base64FromBytes(encodeBlob(iv, ciphertext)),
      );
      return secretStoreSuccess(undefined);
    } catch {
      return SECRET_STORE_FAILURE;
    }
  }

  async load(key: string): Promise<SecretStoreResult<string | null>> {
    const storageKey = storageKeyFor(key);
    if (storageKey === null) return SECRET_STORE_FAILURE;
    let text: string | null;
    try {
      text = await this.kv.getItem(storageKey);
    } catch {
      return SECRET_STORE_FAILURE;
    }
    // No blob means nothing to open: the key is not touched, let alone created.
    if (text === null) return secretStoreSuccess(null);
    const bytes = bytesFromBase64(text);
    const decoded = bytes === null ? null : decodeBlob(bytes);
    if (decoded === null) return this.blobFault(storageKey);
    const opened = await this.calls.open(
      base64FromBytes(decoded.iv),
      base64FromBytes(decoded.ciphertext),
      base64FromBytes(aad(key)),
    );
    if (opened.kind === "error") {
      switch (opened.code) {
        case "keyMissing":
        case "keyInvalid":
          await this.wipeKeyAndBlob(storageKey);
          return SECRET_STORE_FAILURE;
        case "badTag":
          return this.blobFault(storageKey);
        default:
          return SECRET_STORE_FAILURE;
      }
    }
    const plain = bytesFromBase64(opened.value);
    const value = plain === null ? null : decodeUtf8Strict(plain);
    plain?.fill(0);
    if (value === null) return this.blobFault(storageKey);
    return secretStoreSuccess(value);
  }

  /** Removes the blob. If that fails, deletes the key too, so the blob left behind can no longer be opened. */
  async clear(key: string): Promise<SecretStoreResult<void>> {
    const storageKey = storageKeyFor(key);
    if (storageKey === null) return SECRET_STORE_FAILURE;
    try {
      await this.kv.removeItem(storageKey);
      return secretStoreSuccess(undefined);
    } catch {
      await this.calls.deleteKey();
      return SECRET_STORE_FAILURE;
    }
  }

  // A constant: nothing about the contents may reach a log through this.
  toString(): string {
    return "KeystoreSessionStore";
  }

  private async blobFault(
    storageKey: string,
  ): Promise<SecretStoreResult<never>> {
    await this.kv.removeItem(storageKey).catch(() => undefined);
    return SECRET_STORE_FAILURE;
  }

  // A wipe that itself fails leaves the fault in place: the next call meets it again.
  private async wipeKeyAndBlob(storageKey: string): Promise<void> {
    await this.calls.deleteKey();
    await this.kv.removeItem(storageKey).catch(() => undefined);
  }
}
