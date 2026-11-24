// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type * as KeplerCrypto from "@amazon-devices/keplercrypto";
import { IV_LENGTH } from "./blobCodec";
import {
  AuthenticationFailed,
  type CryptoPort,
  type FilePort,
} from "./cryptoFileStore";

// The real ports of the crypto-file store (docs/design/secret-store.md §4b), over Amazon's `keplercrypto` and
// `kepler-file-system`. Only the shape of the calls is tested off the device (cryptoPorts.test.ts, with fakes); what the
// real turbo modules do is a device check (docs/spikes/vega-device-checks.md).
//
// Both packages are loaded when `findCryptoPorts` runs, which `createSessionStore` does lazily: when its first decision needs
// them (a probe that fails never asks), at most once. It runs in a try, and a failure to load either is "no ports": a
// package's JS can throw at import on an OS that lacks its native part (#120), and that must lose this backend, not the app.
//
// Randomness comes ONLY from the `Crypto` instance's `getRandom` (not a module export: the module has none, which is what
// the Nov 22 check looked for), validated byte by byte. There is no other source and no `Math.random`.

const KEY_BITS = 256;
const TAG_BITS = 128;
const TEXT_ENCODING = "UTF-8";

type KeplerCryptoModule = typeof KeplerCrypto;
type CryptoInstance = KeplerCrypto.Crypto;

/** The part of `KeplerFileSystem` this store calls. */
export interface FileSystemModule {
  exists(path: string): Promise<boolean>;
  readFileAsString(path: string, encoding: string): Promise<string>;
  writeStringToFile(
    path: string,
    content: string,
    encoding: string,
  ): Promise<number>;
  removeFile(path: string): Promise<void>;
}

/** A copy of `bytes` as its own ArrayBuffer (the API takes ArrayBuffers, and a view may be a window on a larger one). */
function bufferOf(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer;
}

/** keplercrypto's own error classes set `name`; the module does not export `SecurityError` to compare against. */
function isSecurityError(rejection: unknown): boolean {
  return (
    typeof rejection === "object" &&
    rejection !== null &&
    (rejection as { name?: unknown }).name === "SecurityError"
  );
}

function bytesOf(buffer: ArrayBuffer): Uint8Array {
  return new Uint8Array(buffer.slice(0));
}

export function cryptoPortOf(
  kc: KeplerCryptoModule,
  crypto: CryptoInstance,
): CryptoPort {
  const aes = (): KeplerCrypto.SymmetricAlgorithm =>
    crypto.getSymmetricAlgorithmByName(kc.SymmetricAlgorithm.AES256);
  const purposes = [kc.KeyPurpose.ENCRYPT, kc.KeyPurpose.DECRYPT];

  // The GCM builder for `key` and `nonce`: the nonce must be 12 bytes, our own contract (`IV_LENGTH`), else nothing is
  // sealed. The platform's own `gcm.ivSize` is NOT compared: on the Fire TV stick it reports 1 (a number that is not an iv
  // length), and the iv length is what the platform enforces itself (a 12-byte iv seals, a 1-byte iv is refused with
  // InvalidArgumentError "Unsupported IV length"; measured on the stick, #262).
  const builderFor = async (
    rawKey: Uint8Array,
    nonce: Uint8Array,
    aad: Uint8Array,
  ): Promise<KeplerCrypto.GcmContextBuilder> => {
    // Before any key material reaches the platform.
    if (nonce.length !== IV_LENGTH) throw new Error("iv size");
    const keyBuilder = crypto.makeSymmetricKeyBuilder();
    keyBuilder.exportable = false;
    keyBuilder.purposes = purposes;
    const key = await keyBuilder.buildFromRaw(bufferOf(rawKey));
    const gcm = crypto.makeGcmCipherContextBuilder(aes());
    gcm.key = key;
    gcm.iv = bufferOf(nonce);
    gcm.additionalData = bufferOf(aad);
    gcm.tagLength = TAG_BITS;
    return gcm;
  };

  return {
    async randomBytes(length) {
      if (typeof crypto.getRandom !== "function") throw new Error("no random");
      const values: unknown = await crypto.getRandom(length);
      if (!Array.isArray(values) || values.length !== length) {
        throw new Error("random length");
      }
      const out = new Uint8Array(length);
      for (let i = 0; i < length; i++) {
        const v: unknown = values[i];
        if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 255) {
          throw new Error("random value");
        }
        out[i] = v;
      }
      return out;
    },
    async generateKey() {
      const builder = crypto.makeSymmetricKeyBuilder();
      builder.exportable = true;
      builder.purposes = purposes;
      builder.bits = KEY_BITS;
      const key = await builder.buildGenerated();
      return bytesOf(await key.exportRaw());
    },
    async encrypt(key, nonce, aad, plain) {
      const gcm = await builderFor(key, nonce, aad);
      const context = gcm.buildEncryptionContext();
      return bytesOf(await context.encrypt(bufferOf(plain)));
    },
    async decrypt(key, nonce, aad, sealed) {
      // A fault while importing the key or building the context proves nothing about the data: it passes through as it is.
      const gcm = await builderFor(key, nonce, aad);
      const context = gcm.buildDecryptionContext();
      let opened: ArrayBuffer;
      try {
        opened = await context.decrypt(bufferOf(sealed));
      } catch (rejection) {
        // Only the decrypt call's own SecurityError ("the decryption operation fails": the tag, the key or the additional
        // data is wrong) is "does not authenticate". Anything else is not proof the record is damaged.
        throw isSecurityError(rejection)
          ? new AuthenticationFailed()
          : rejection;
      }
      return bytesOf(opened);
    },
  };
}

export function filePortOf(fs: FileSystemModule): FilePort {
  return {
    exists: (path) => fs.exists(path),
    read: (path) => fs.readFileAsString(path, TEXT_ENCODING),
    async write(path, text) {
      await fs.writeStringToFile(path, text, TEXT_ENCODING);
    },
    remove: (path) => fs.removeFile(path),
  };
}

/** The real file port, or null when the file system package cannot be loaded here. Never throws. */
export function findFilePort(): FilePort | null {
  try {
    const fsModule = require("@amazon-devices/kepler-file-system") as {
      KeplerFileSystem?: FileSystemModule;
    };
    return fsModule.KeplerFileSystem === undefined
      ? null
      : filePortOf(fsModule.KeplerFileSystem);
  } catch {
    return null;
  }
}

/** The real ports, or null when either package cannot be loaded here. Never throws. */
export function findCryptoPorts(): {
  readonly crypto: CryptoPort;
  readonly files: FilePort;
} | null {
  const files = findFilePort();
  if (files === null) return null;
  try {
    const kc = require("@amazon-devices/keplercrypto") as KeplerCryptoModule;
    return { crypto: cryptoPortOf(kc, new kc.Crypto()), files };
  } catch {
    return null;
  }
}
