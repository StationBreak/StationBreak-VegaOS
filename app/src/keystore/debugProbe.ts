// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { trace } from "../debugTrace";
import { findFilePort, type FilePort } from "../platform/filePort";
import { fileKeyValueStore } from "../storage/fileKeyValueStore";
import { base64FromBytes, bytesFromBase64 } from "./blobCodec";
import { AuthenticationFailed, type CryptoPort } from "./cryptoFileStore";
import { findCryptoPorts } from "./keplerCryptoPorts";
import {
  findKeystoreNative,
  KeystoreCalls,
  type KeystoreNative,
} from "./nativeKeystore";

// DEBUG BUILDS ONLY: the device checks of the crypto-file backend (#60, docs/spikes/vega-device-checks.md), run once at
// launch and reported as fixed words. `index.js` requires this file only under the literal `__DEV__`, so a Release bundle
// does not contain it; `startProbe` also returns at once when `__DEV__` is false, and `trace` prints nothing in a release build.
//
// It uses synthetic data only (a fresh key and nonce, the text "synthetic") and one probe-only file, `probe-iv`, which it
// removes: never the session's storage key or its slot files. Nothing but the fixed words below is printed: no byte of a
// key, nonce, record or text, and no error message.
//
// What it cannot say: the NAME of the error the platform gives when the private keystore is opened (NotSupportedError,
// NoSuchKeystoreError, SecurityError, NoSuchComponentError). The native module catches those four and reports one answer,
// `unavailable`/`none` (StationBreakKeystore.cpp, `openKeystore`), so the app sees only that. `probe:keystore` reports what
// the module says; the name itself needs a native change.

export interface ProbeLine {
  readonly stage: string;
  readonly word: string;
}

export interface ProbeDeps {
  readonly crypto: CryptoPort | null;
  readonly files: FilePort | null;
  readonly native: KeystoreNative | null;
}

type Say = (stage: string, word: string) => void;

const PROBE_KEY = "probe-iv";
const IV_LENGTH = 12;

function keystoreWord(
  result:
    | { kind: "ok"; value: { status: string; level: string } }
    | { kind: "error"; code: string },
): string {
  if (result.kind === "error") return `error-${result.code.toLowerCase()}`;
  const { status, level } = result.value;
  const levelWord =
    level === "tee" || level === "software" || level === "none"
      ? level
      : "other";
  if (status === "ok") return `ok-${levelWord}`;
  return `unavailable-${levelWord}`;
}

async function ivChecks(
  crypto: CryptoPort,
  files: FilePort,
  nonce: Uint8Array,
  say: Say,
): Promise<void> {
  const store = fileKeyValueStore(files);
  try {
    const key = await crypto.generateKey();
    const aad = new TextEncoder().encode("probe");
    const sealed = await crypto.encrypt(
      key,
      nonce,
      aad,
      new TextEncoder().encode("synthetic"),
    );
    // Through a stored record, as the real store keeps one: read back, then decoded.
    await store.setItem(
      PROBE_KEY,
      JSON.stringify({
        iv: base64FromBytes(nonce),
        ct: base64FromBytes(sealed),
      }),
    );
    const record = JSON.parse((await store.getItem(PROBE_KEY)) ?? "null") as {
      iv: string;
      ct: string;
    };
    const iv = bytesFromBase64(record.iv);
    const ct = bytesFromBase64(record.ct);
    if (iv === null || ct === null) throw new Error("record");
    let opened = true;
    try {
      await crypto.decrypt(key, iv, aad, ct);
    } catch {
      opened = false;
    }
    say("probe:iv-control", opened ? "ok" : "failed");
    if (!opened) return say("probe:iv-flip", "skipped");
    // Byte 12 (index 11) changed: an IV the platform honours in full does not open the record.
    const flipped = iv.slice();
    flipped[IV_LENGTH - 1] = (flipped[IV_LENGTH - 1] + 1) % 256;
    try {
      await crypto.decrypt(key, flipped, aad, ct);
      say("probe:iv-flip", "ok");
    } catch (rejection) {
      say(
        "probe:iv-flip",
        rejection instanceof AuthenticationFailed ? "securityerror" : "other",
      );
    }
  } catch {
    say("probe:iv-control", "failed");
    say("probe:iv-flip", "skipped");
  } finally {
    await store.removeItem(PROBE_KEY).catch(() => undefined);
  }
}

/** Runs the checks over `deps` and says each result. Never throws. */
export async function runProbe(deps: ProbeDeps, say: Say): Promise<void> {
  let nonce: Uint8Array | null = null;
  try {
    if (deps.crypto === null) throw new Error("no crypto");
    const bytes = await deps.crypto.randomBytes(IV_LENGTH);
    if (bytes.length !== IV_LENGTH) throw new Error("length");
    nonce = bytes;
    say("probe:getrandom", "ok");
  } catch {
    say("probe:getrandom", "unavailable");
  }
  if (deps.crypto !== null && deps.files !== null && nonce !== null) {
    await ivChecks(deps.crypto, deps.files, nonce, say);
  } else {
    say("probe:iv-flip", "skipped");
  }
  try {
    say(
      "probe:keystore",
      deps.native === null
        ? "module-absent"
        : keystoreWord(await new KeystoreCalls(deps.native).available()),
    );
  } catch {
    say("probe:keystore", "error-failed");
  }
}

/** The debug launch hook (index.js): finds the real ports and runs the probe once. Never throws. */
export function startProbe(): void {
  if (!__DEV__) return;
  const ports = findCryptoPorts();
  runProbe(
    {
      crypto: ports?.crypto ?? null,
      files: ports?.files ?? findFilePort(),
      native: findKeystoreNative(),
    },
    (stage, word) => trace(stage, word),
  ).catch(() => undefined);
}
