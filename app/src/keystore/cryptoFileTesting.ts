// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Test helpers for the crypto-file store: a crypto port that really seals (AES-256-GCM from Node's crypto, so a flipped
// byte or a changed AAD is refused as the device would) with a scripted random source, and a file port that is a map with
// switches for faults. Imported by tests only; production wiring never sees it. Synthetic data only.

/* global jest */
import type { FilePort } from "../platform/filePort";
import { AuthenticationFailed, type CryptoPort } from "./cryptoFileStore";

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
  toString(encoding?: "base64" | "utf8"): string;
}
declare const Buffer: {
  from(bytes: Uint8Array): NodeBuffer;
  concat(list: Uint8Array[]): NodeBuffer;
};

const TAG = 16;

/** A crypto port that seals with real AES-256-GCM. Every call is recorded. */
export class FakeCrypto implements CryptoPort {
  readonly nonces: string[] = [];
  readonly keys: string[] = [];
  randomCalls = 0;
  generateCalls = 0;
  encryptCalls = 0;
  decryptCalls = 0;
  /** What a method does instead, for one test (the first call that finds it set). */
  failRandom: (() => Promise<Uint8Array>) | null = null;
  failGenerate: (() => Promise<Uint8Array>) | null = null;
  failEncrypt: (() => Promise<Uint8Array>) | null = null;
  /** Makes `decrypt` reject with this instead (an `AuthenticationFailed`, or any other fault), for the calls after it is set. */
  failDecrypt: (() => Promise<Uint8Array>) | null = null;
  /** When set, the random source gives these nonces in turn (a repeat is how a test makes a reuse). */
  scriptedNonces: Uint8Array[] | null = null;

  async randomBytes(length: number): Promise<Uint8Array> {
    this.randomCalls++;
    if (this.failRandom !== null) return this.failRandom();
    const scripted = this.scriptedNonces?.shift();
    const out = scripted ?? new Uint8Array(nodeCrypto.randomBytes(length));
    this.nonces.push(Buffer.from(out).toString("base64"));
    return out;
  }

  async generateKey(): Promise<Uint8Array> {
    this.generateCalls++;
    if (this.failGenerate !== null) return this.failGenerate();
    const key = new Uint8Array(nodeCrypto.randomBytes(32));
    this.keys.push(Buffer.from(key).toString("base64"));
    return key;
  }

  async encrypt(
    key: Uint8Array,
    nonce: Uint8Array,
    aad: Uint8Array,
    plain: Uint8Array,
  ): Promise<Uint8Array> {
    this.encryptCalls++;
    if (this.failEncrypt !== null) return this.failEncrypt();
    const cipher = nodeCrypto.createCipheriv("aes-256-gcm", key, nonce);
    cipher.setAAD(aad);
    const body = Buffer.concat([cipher.update(plain), cipher.final()]);
    return new Uint8Array(Buffer.concat([body, cipher.getAuthTag()]));
  }

  async decrypt(
    key: Uint8Array,
    nonce: Uint8Array,
    aad: Uint8Array,
    sealed: Uint8Array,
  ): Promise<Uint8Array> {
    this.decryptCalls++;
    if (this.failDecrypt !== null) return this.failDecrypt();
    // What the real platform does: a tag, key or additional data that does not authenticate is an AuthenticationFailed.
    try {
      if (sealed.length < TAG) throw new Error("short");
      const decipher = nodeCrypto.createDecipheriv("aes-256-gcm", key, nonce);
      decipher.setAAD(aad);
      decipher.setAuthTag(sealed.slice(sealed.length - TAG));
      return new Uint8Array(
        Buffer.concat([
          decipher.update(sealed.slice(0, sealed.length - TAG)),
          decipher.final(),
        ]),
      );
    } catch {
      throw new AuthenticationFailed();
    }
  }
}

/** A file port that is a map, recording every operation, with switches for faults. */
export class FakeFiles implements FilePort {
  readonly files = new Map<string, string>();
  readonly log: string[] = [];
  failRead = new Set<string>();
  /** A read fault that happens once and then clears (a hiccup), for the paths in the set. */
  failReadOnce = new Set<string>();
  failExists = new Set<string>();
  failWrite = new Set<string>();
  failRemove = new Set<string>();
  /** A write that keeps only the first `n` characters of the text (a torn write), for the paths in the set. */
  tearWrite = new Map<string, number>();
  /** A remove that reports success and leaves the file (a platform that lies). */
  silentRemove = new Set<string>();
  /**
   * Like the stick's `writeStringToFile`: a write over an EXISTING file rejects (AlreadyExists), there is no replace
   * (measured on the stick, #262). On by default; a test that wants the old overwriting behaviour turns it off.
   */
  rejectOverwrite = true;

  async exists(path: string): Promise<boolean> {
    this.log.push(`exists ${path}`);
    if (this.failExists.has(path)) throw new Error("exists");
    return this.files.has(path);
  }

  async read(path: string): Promise<string> {
    this.log.push(`read ${path}`);
    if (this.failRead.has(path) || this.failReadOnce.delete(path)) {
      throw new Error("read");
    }
    const text = this.files.get(path);
    if (text === undefined) throw new Error("missing");
    return text;
  }

  async write(path: string, text: string): Promise<void> {
    this.log.push(`write ${path}`);
    if (this.failWrite.has(path)) throw new Error("write");
    if (this.rejectOverwrite && this.files.has(path)) {
      throw new Error("AlreadyExistsError");
    }
    const tear = this.tearWrite.get(path);
    this.files.set(path, tear === undefined ? text : text.slice(0, tear));
  }

  async remove(path: string): Promise<void> {
    this.log.push(`remove ${path}`);
    if (this.failRemove.has(path)) throw new Error("remove");
    if (!this.silentRemove.has(path)) this.files.delete(path);
  }
}
