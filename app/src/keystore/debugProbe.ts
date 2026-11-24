// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { trace } from "../debugTrace";
import { findFilePort, type FilePort } from "../platform/filePort";
import { fileKeyValueStore } from "../storage/fileKeyValueStore";
import { base64FromBytes, bytesFromBase64 } from "./blobCodec";
import { AuthenticationFailed, type CryptoPort } from "./cryptoFileStore";
import { findCryptoPorts, type FaultStage } from "./keplerCryptoPorts";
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

/** The last decrypt rejection the crypto port saw, as it saw it (see `FaultObserver`). Never printed as it is. */
export interface ProbeFaults {
  last: { readonly stage: FaultStage; readonly rejection: unknown } | null;
}

export interface ProbeDeps {
  readonly crypto: CryptoPort | null;
  readonly files: FilePort | null;
  readonly native: KeystoreNative | null;
  /** Filled by the crypto port's fault observer, when the probe made the port; absent in tests that do not need it. */
  readonly faults?: ProbeFaults;
}

type Say = (probeStage: string, probeWord: string) => void;

const PROBE_KEY = "probe-iv";
const IV_LENGTH = 12;

// The words for a failed native call: an explicit table over the contract's codes, so nothing else can reach a log line.
const ERROR_WORDS: Readonly<Record<string, string>> = {
  unavailable: "error-unavailable",
  keyMissing: "error-keymissing",
  keyInvalid: "error-keyinvalid",
  badTag: "error-badtag",
  failed: "error-failed",
};

export function keystoreWord(
  result:
    | { kind: "ok"; value: { status: string; level: string } }
    | { kind: "error"; code: string },
): string {
  if (result.kind === "error") {
    return Object.prototype.hasOwnProperty.call(ERROR_WORDS, result.code)
      ? ERROR_WORDS[result.code]
      : "error-other";
  }
  const { status, level } = result.value;
  const levelWord =
    level === "tee" || level === "software" || level === "none"
      ? level
      : "other";
  return `${status === "ok" ? "ok" : "unavailable"}-${levelWord}`;
}

// The platform error names a bad decrypt may carry, as log words. Anything else is "unknown": a name is the platform's text.
const FAULT_NAMES: Readonly<Record<string, string>> = {
  SecurityError: "securityerror",
  OperationError: "operationerror",
  InvalidAccessError: "invalidaccesserror",
  DataError: "dataerror",
  NotSupportedError: "notsupportederror",
  TypeError: "typeerror",
  RangeError: "rangeerror",
  InvalidArgumentError: "invalidargumenterror",
};

/** The word for a rejection's `name` through the closed list above; never the message. */
export function faultNameWord(rejection: unknown): string {
  const name =
    typeof rejection === "object" && rejection !== null
      ? (rejection as { name?: unknown }).name
      : undefined;
  return typeof name === "string" &&
    Object.prototype.hasOwnProperty.call(FAULT_NAMES, name)
    ? FAULT_NAMES[name]
    : "unknown";
}

const STAGE_WORDS: readonly string[] = ["ivsize", "build", "decrypt"];

const PLAINTEXT = "synthetic";

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

async function ivChecks(
  crypto: CryptoPort,
  files: FilePort,
  nonce: Uint8Array,
  say: Say,
  faults: ProbeFaults | undefined,
): Promise<void> {
  const store = fileKeyValueStore(files);
  try {
    const key = await crypto.generateKey();
    const aad = new TextEncoder().encode("probe");
    const sealed = await crypto.encrypt(
      key,
      nonce,
      aad,
      new TextEncoder().encode(PLAINTEXT),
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
      // The control must give back the plaintext, not merely not throw.
      opened = sameBytes(
        await crypto.decrypt(key, iv, aad, ct),
        new TextEncoder().encode(PLAINTEXT),
      );
    } catch {
      opened = false;
    }
    say("probe:iv-control", opened ? "ok" : "failed");
    if (!opened) return say("probe:iv-flip", "skipped");
    // Byte 12 (index 11) changed: an IV the platform honours in full does not open the record.
    const flipped = iv.slice();
    flipped[IV_LENGTH - 1] = (flipped[IV_LENGTH - 1] + 1) % 256;
    if (faults !== undefined) faults.last = null;
    try {
      await crypto.decrypt(key, flipped, aad, ct);
      say("probe:iv-flip", "ok");
    } catch (rejection) {
      if (rejection instanceof AuthenticationFailed) {
        say("probe:iv-flip", "securityerror");
      } else {
        say("probe:iv-flip", "other");
        // Which platform fault, and where it was thrown (the names are a closed list; the message is never read).
        const seen = faults?.last ?? null;
        say("probe:iv-fault", faultNameWord(seen?.rejection ?? rejection));
        say(
          "probe:iv-where",
          seen !== null && STAGE_WORDS.includes(seen.stage)
            ? seen.stage
            : "unknown",
        );
      }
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
    try {
      await ivChecks(deps.crypto, deps.files, nonce, say, deps.faults);
    } catch {
      // A fault in saying a result or in the cleanup must not lose the keystore line below.
    }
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
  const faults: ProbeFaults = { last: null };
  const ports = findCryptoPorts((stage, rejection) => {
    faults.last = { stage, rejection };
  });
  runProbe(
    {
      crypto: ports?.crypto ?? null,
      files: ports?.files ?? findFilePort(),
      native: findKeystoreNative(),
      faults,
    },
    (probeStage, probeWord) => trace(probeStage, probeWord),
  ).catch(() => undefined);
}
