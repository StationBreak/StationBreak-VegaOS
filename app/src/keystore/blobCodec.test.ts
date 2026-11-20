// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Ported case by case from the reference
// `data/settings/src/test/kotlin/tv/stationbreak/data/settings/keystore/BlobCodecTest.kt` (ea9c698). The file-name
// vector becomes the storage-key constant, checked against Node's SHA-256.

import {
  aad,
  base64FromBytes,
  bytesFromBase64,
  decodeBlob,
  encodeBlob,
  SESSION_STORAGE_KEY,
  storageKeyFor,
  TAG_LENGTH,
} from "./blobCodec";

const nodeCrypto = jest.requireActual<{
  createHash(alg: string): {
    update(t: string, e: "utf8"): { digest(e: "hex"): string };
  };
}>("crypto");
declare const Buffer: { from(t: string, e: "utf8"): Iterable<number> };
const utf8 = (text: string) => Uint8Array.from(Buffer.from(text, "utf8"));

const iv = Uint8Array.from({ length: 12 }, (_, i) => i + 1);
const ciphertext = Uint8Array.from({ length: 20 }, (_, i) => i + 100);

describe("BlobCodec", () => {
  it("encode lays out version, IV length, IV, then ciphertext", () => {
    const blob = encodeBlob(iv, ciphertext);
    expect(blob[0]).toBe(1);
    expect(blob[1]).toBe(12);
    expect(blob.slice(2, 14)).toEqual(iv);
    expect(blob.slice(14)).toEqual(ciphertext);
  });

  it("encode refuses an IV that is not 12 bytes", () => {
    expect(() => encodeBlob(new Uint8Array(11), ciphertext)).toThrow();
  });

  it("decode round-trips encode", () => {
    const decoded = decodeBlob(encodeBlob(iv, ciphertext));
    expect(decoded?.iv).toEqual(iv);
    expect(decoded?.ciphertext).toEqual(ciphertext);
  });

  it("decode accepts the shortest valid blob", () => {
    // An empty secret encrypts to just the 16-byte tag.
    const decoded = decodeBlob(encodeBlob(iv, new Uint8Array(TAG_LENGTH)));
    expect(decoded?.ciphertext.length).toBe(TAG_LENGTH);
  });

  it("decode rejects an empty blob", () => {
    expect(decodeBlob(new Uint8Array(0))).toBeNull();
  });

  it("decode rejects a blob shorter than its header", () => {
    expect(decodeBlob(Uint8Array.of(1))).toBeNull();
  });

  it("decode rejects a wrong version", () => {
    const blob = encodeBlob(iv, ciphertext);
    for (const version of [0, 2, 255]) {
      blob[0] = version;
      expect(decodeBlob(blob)).toBeNull();
    }
  });

  it("decode rejects an IV length other than twelve", () => {
    const blob = encodeBlob(iv, ciphertext);
    for (const length of [0, 11, 13, 16, 255]) {
      blob[1] = length;
      expect(decodeBlob(blob)).toBeNull();
    }
  });

  it("decode rejects a blob shorter than header, IV and tag", () => {
    const shortest = encodeBlob(iv, new Uint8Array(TAG_LENGTH));
    expect(decodeBlob(shortest.slice(0, shortest.length - 1))).toBeNull();
    // Truncated inside the IV.
    expect(decodeBlob(shortest.slice(0, 8))).toBeNull();
  });

  it("the AAD is the two header bytes then the UTF-8 key name", () => {
    const a = aad("session");
    expect(a[0]).toBe(1);
    expect(a[1]).toBe(12);
    expect(a.slice(2)).toEqual(utf8("session"));
  });

  it("the AAD differs per key name", () => {
    expect(aad("a")).not.toEqual(aad("b"));
  });

  it("the AAD encodes non-ASCII names as UTF-8", () => {
    expect(aad("é").slice(2, 4)).toEqual(utf8("é"));
  });

  it("the storage key is a prefix and the hex SHA-256 of the key name, never the name", () => {
    const hex = nodeCrypto
      .createHash("sha256")
      .update("session", "utf8")
      .digest("hex");
    expect(SESSION_STORAGE_KEY).toBe(`stationbreak.secret.${hex}`);
    expect(storageKeyFor("session")).toBe(SESSION_STORAGE_KEY);
    expect(SESSION_STORAGE_KEY).not.toContain("session");
  });

  it("any other key name has no storage key", () => {
    expect(storageKeyFor("device_id")).toBeNull();
    expect(storageKeyFor("")).toBeNull();
  });

  it("base64 round-trips every byte value, and refuses text that is not base64", () => {
    const all = Uint8Array.from({ length: 256 }, (_, i) => i);
    expect(bytesFromBase64(base64FromBytes(all))).toEqual(all);
    expect(bytesFromBase64("not base64!")).toBeNull();
  });
});
