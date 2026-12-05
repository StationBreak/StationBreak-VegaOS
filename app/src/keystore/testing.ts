// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Test helpers for the session store: a native keystore module that really seals (AES-256-GCM from Node's crypto, so
// a flipped byte or a changed AAD is refused as the device would), and the byte helpers its tests use. Imported by
// tests only (keystore/sessionStore.test.ts, noStorage.test.ts); production wiring never sees it.

/* global jest */
import { KEYSTORE_CONTRACT_VERSION } from "./keystoreContract";
import type {
  KeystoreAvailability,
  KeystoreNative,
  SealedBytes,
} from "./nativeKeystore";

interface NodeCipher {
  setAAD(b: Uint8Array): void;
  update(b: Uint8Array): Uint8Array;
  final(): Uint8Array;
  getAuthTag(): Uint8Array;
  setAuthTag(b: Uint8Array): void;
}
const nodeCrypto = jest.requireActual<{
  randomBytes(n: number): Uint8Array;
  createCipheriv(alg: string, key: Uint8Array, iv: Uint8Array): NodeCipher;
  createDecipheriv(alg: string, key: Uint8Array, iv: Uint8Array): NodeCipher;
}>("crypto");
interface NodeBuffer extends Uint8Array {
  toString(encoding?: "base64" | "utf8" | "hex"): string;
}
declare const Buffer: {
  from(text: string, encoding: "base64" | "utf8" | "hex"): NodeBuffer;
  from(bytes: Uint8Array): NodeBuffer;
  concat(list: Uint8Array[]): NodeBuffer;
};

export const b64 = (bytes: Uint8Array): string =>
  Buffer.from(bytes).toString("base64");
export const unb64 = (text: string): Uint8Array => Buffer.from(text, "base64");
export const utf8Bytes = (text: string): Uint8Array =>
  Buffer.from(text, "utf8");
export const utf8Text = (bytes: Uint8Array): string =>
  Buffer.from(bytes).toString("utf8");

/**
 * Whether `value` holds `secret` in any form a store might write it: plain, the decimal byte list ("112,97,..."), hex, base64 of its UTF-8,
 * or inside a base64 or hex run found in the value (the run decoded at every alignment, so a secret that does not start on a 3-byte
 * boundary of an encoded blob is found too, and base64url too). Tests only: "no password anywhere" must not mean "not in one spelling".
 */
export function holdsSecret(value: string, secret: string): boolean {
  const bytes = utf8Bytes(secret);
  const spellings = [
    secret,
    b64(bytes),
    [...bytes].join(","),
    Buffer.from(bytes).toString("hex"),
  ];
  if (spellings.some((form) => value.includes(form))) return true;
  for (const run of value.match(/[A-Za-z0-9+/_-]{16,}={0,2}/g) ?? []) {
    const standard = run.replace(/-/g, "+").replace(/_/g, "/");
    for (let skip = 0; skip < 4; skip++) {
      const part = standard.slice(skip).replace(/[=]+$/, "");
      const whole = part.slice(0, part.length - (part.length % 4));
      if (whole === "") continue;
      if (utf8Text(unb64(whole)).includes(secret)) return true;
      const raw = [...unb64(whole)].map((b) => String.fromCharCode(b)).join("");
      if (raw.includes(secret)) return true;
    }
    if (/^[0-9a-fA-F]+$/.test(run) && run.length % 2 === 0) {
      if (utf8Text(Buffer.from(run, "hex")).includes(secret)) return true;
    }
  }
  return false;
}

/** A rejection the way the native module makes one: an Error whose message is the code. */
export const reject = (code: string): Promise<never> =>
  Promise.reject(new Error(code));

/** A native module that seals with a real AES-256-GCM key it keeps in memory. */
export class FakeNative implements KeystoreNative {
  key: Uint8Array | null = null;
  availability: KeystoreAvailability = {
    contract: KEYSTORE_CONTRACT_VERSION,
    status: "ok",
    level: "tee",
  };
  availableCalls = 0;
  deleteKeyCalls = 0;
  sealCalls = 0;
  openCalls = 0;
  /** What a method does instead, for one test. */
  override: Partial<Record<keyof KeystoreNative, () => Promise<never>>> = {};

  getConstants() {
    return {};
  }
  getMajorVersion() {
    return 1;
  }
  getMinorVersion() {
    return 0;
  }
  getPatchVersion() {
    return 0;
  }

  available(): Promise<KeystoreAvailability> {
    this.availableCalls++;
    if (this.override.available) return this.override.available();
    return Promise.resolve(this.availability);
  }

  seal(plainB64: string, aadB64: string): Promise<SealedBytes> {
    this.sealCalls++;
    if (this.override.seal) return this.override.seal();
    const created = this.key === null;
    if (this.key === null) this.key = nodeCrypto.randomBytes(32);
    const iv = nodeCrypto.randomBytes(12);
    const cipher = nodeCrypto.createCipheriv("aes-256-gcm", this.key, iv);
    cipher.setAAD(unb64(aadB64));
    const ct = Buffer.concat([
      cipher.update(unb64(plainB64)),
      cipher.final(),
      cipher.getAuthTag(),
    ]);
    return Promise.resolve({ ivB64: b64(iv), ctB64: b64(ct), created });
  }

  open(ivB64: string, ctB64: string, aadB64: string): Promise<string> {
    this.openCalls++;
    if (this.override.open) return this.override.open();
    if (this.key === null) return reject("keyMissing");
    const all = unb64(ctB64);
    const decipher = nodeCrypto.createDecipheriv(
      "aes-256-gcm",
      this.key,
      unb64(ivB64),
    );
    decipher.setAAD(unb64(aadB64));
    decipher.setAuthTag(all.slice(all.length - 16));
    try {
      const plain = Buffer.concat([
        decipher.update(all.slice(0, all.length - 16)),
        decipher.final(),
      ]);
      return Promise.resolve(b64(plain));
    } catch {
      return reject("badTag");
    }
  }

  deleteKey(): Promise<void> {
    this.deleteKeyCalls++;
    if (this.override.deleteKey) return this.override.deleteKey();
    this.key = null;
    return Promise.resolve();
  }
}
