// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/* global TextEncoder */
import { decode as decodeBase64, encode as encodeBase64 } from "base-64";

// The stored blob (reference `data/settings/src/main/kotlin/tv/stationbreak/data/settings/keystore/BlobCodec.kt`,
// ea9c698; docs/design/secret-store.md §2): `[version][ivLength][iv][ciphertext + tag]`. The two header bytes and the
// secret's key name are GCM's additional authenticated data, so neither the header nor a move to another key name
// goes unnoticed.

const VERSION = 1;
export const IV_LENGTH = 12;
export const TAG_LENGTH = 16;
const HEADER_LENGTH = 2;

export interface DecodedBlob {
  readonly iv: Uint8Array;
  readonly ciphertext: Uint8Array;
}

export function encodeBlob(iv: Uint8Array, ciphertext: Uint8Array): Uint8Array {
  if (iv.length !== IV_LENGTH) throw new Error(`iv must be ${IV_LENGTH} bytes`);
  const blob = new Uint8Array(HEADER_LENGTH + iv.length + ciphertext.length);
  blob[0] = VERSION;
  blob[1] = IV_LENGTH;
  blob.set(iv, HEADER_LENGTH);
  blob.set(ciphertext, HEADER_LENGTH + IV_LENGTH);
  return blob;
}

/** Null for any blob this version didn't write: a wrong version, a wrong IV length or too short to hold a tag. */
export function decodeBlob(blob: Uint8Array): DecodedBlob | null {
  const valid =
    blob.length >= HEADER_LENGTH + IV_LENGTH + TAG_LENGTH &&
    blob[0] === VERSION &&
    blob[1] === IV_LENGTH;
  if (!valid) return null;
  return {
    iv: blob.slice(HEADER_LENGTH, HEADER_LENGTH + IV_LENGTH),
    ciphertext: blob.slice(HEADER_LENGTH + IV_LENGTH),
  };
}

/** The additional authenticated data for `keyName`: the two header bytes, then the name's UTF-8. */
export function aad(keyName: string): Uint8Array {
  const name = new TextEncoder().encode(keyName);
  const out = new Uint8Array(HEADER_LENGTH + name.length);
  out[0] = VERSION;
  out[1] = IV_LENGTH;
  out.set(name, HEADER_LENGTH);
  return out;
}

// The reference names each blob file by the hex SHA-256 of its key name, so no name is ever in a path. The session
// store keeps exactly one key, so its storage key is that hash as a constant (blobCodec.test.ts checks it against
// SHA-256), and every other key name has none: the store refuses it rather than inventing a name.
const SESSION_KEY_NAME = "session";
export const SESSION_STORAGE_KEY =
  "stationbreak.secret.3f3af1ecebbd1410ab417ec0d27bbfcb5d340e177ae159b59fc8626c2dfd9175";

/** The storage key for `keyName`, or null for any name but the session's. */
export function storageKeyFor(keyName: string): string | null {
  return keyName === SESSION_KEY_NAME ? SESSION_STORAGE_KEY : null;
}

export function base64FromBytes(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return encodeBase64(binary);
}

/** The bytes of `text`, or null when it is not base64. */
export function bytesFromBase64(text: string): Uint8Array | null {
  let binary: string;
  try {
    binary = decodeBase64(text);
  } catch {
    return null;
  }
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}
