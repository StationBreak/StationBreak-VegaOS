// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type * as KeplerCrypto from "@amazon-devices/keplercrypto";
import { PIN_ALGS } from "@stationbreak/core";
import { trace } from "../debugTrace";
import { pbkdfPortOf } from "./pbkdfPort";

// DEBUG BUILDS ONLY: the device checks of the Kids Mode lock's PBKDF2 (docs/design/kids-lock-pin-storage.md section 9, checks 1.1b of the
// device runbook), run once at launch and reported as fixed words and whole numbers. `index.js` requires this file only under the literal
// `__DEV__`, so a Release bundle does not contain it; `startPbkdfProbe` also returns at once when `__DEV__` is false, and `trace` prints nothing in
// a release build.
//
// It says: the digests the platform lists (the names the platform itself reports, as lower-case words), and for each digest the lock may use
// (sha1, sha256) whether the real derive path (`pbkdfPortOf(...).derive`, the one the lock uses: the DERIVE-only key from raw bytes, the PBKDF2
// context, `deriveBits(20)`) works at 10,000 rounds, and how long it takes in milliseconds (a warm-up, then three timed runs, one line each).
//
// The input is a FIXED, NON-SECRET test value: the four bytes "test" and the salt bytes 1 to 16. It is not a PIN, nothing derived is printed or kept
// (only whether a result of the right length came back), nothing is stored, and the lock's own files and keys are not touched. An error is
// reported only as a word from a closed table, never its message.

export interface PbkdfProbeDeps {
  /** The platform's digest names as it reports them; null when the module is absent. Throws when the platform throws. */
  readonly digestNames: (() => readonly string[]) | null;
  /** The lock's real PBKDF2 port over the same module; null when the module is absent. */
  readonly port: ReturnType<typeof pbkdfPortOf> | null;
  /** A millisecond clock. */
  readonly now: () => number;
}

export type Say = (stage: string, word: string, n?: number) => void;

const ROUNDS = 10_000;
const KEY_BYTES = 20;
const TEST_INPUT = "test";
const TEST_SALT = new Uint8Array(16).map((_, i) => i + 1);
const TIMED_RUNS = 3;
const WORD = /^[a-z][a-z0-9-]{0,23}$/;

/** A platform digest name as a trace word: lower case, letters, digits and hyphens, or "other" (never a free string). */
export function digestWord(name: unknown): string {
  if (typeof name !== "string") return "other";
  const word = name.toLowerCase();
  return WORD.test(word) ? word : "other";
}

const ERROR_WORDS: Readonly<Record<string, string>> = {
  InvalidArgumentError: "error-invalidargument",
  SecurityError: "error-security",
  NotSupportedError: "error-notsupported",
};
const OWN_MESSAGES: Readonly<Record<string, string>> = {
  "derived length": "error-length",
  "digest not supported": "error-unlisted",
};

/** A rejection as a word from a closed table: the platform's error class, or one of the port's own two messages; never anything else. */
export function errorWord(rejection: unknown): string {
  if (typeof rejection !== "object" || rejection === null) return "error-other";
  const { name, message } = rejection as { name?: unknown; message?: unknown };
  if (
    typeof message === "string" &&
    Object.prototype.hasOwnProperty.call(OWN_MESSAGES, message)
  ) {
    return OWN_MESSAGES[message] ?? "error-other";
  }
  if (
    typeof name === "string" &&
    Object.prototype.hasOwnProperty.call(ERROR_WORDS, name)
  ) {
    return ERROR_WORDS[name] ?? "error-other";
  }
  return "error-other";
}

export async function runPbkdfProbe(
  deps: PbkdfProbeDeps,
  say: Say,
): Promise<void> {
  if (deps.digestNames === null || deps.port === null) {
    say("probe:pbkdf-module", "module-absent");
    return;
  }
  say("probe:pbkdf-module", "loaded");
  try {
    const names = deps.digestNames();
    say("probe:digest-count", "listed", names.length);
    for (const name of names) say("probe:digest", digestWord(name));
  } catch (rejection) {
    say("probe:digest-count", errorWord(rejection));
  }
  let listed: readonly string[] = [];
  try {
    listed = await deps.port.supportedAlgs();
  } catch (rejection) {
    say("probe:pbkdf", errorWord(rejection));
    return;
  }
  for (const alg of PIN_ALGS) {
    if (!listed.includes(alg)) {
      say("probe:pbkdf", `${alg}-unlisted`);
      continue;
    }
    try {
      // The real path, at the lock's rounds and key length. Only the answer's length is checked (by the port); nothing of it is kept or printed.
      await deps.port.derive(alg, TEST_INPUT, TEST_SALT, ROUNDS, KEY_BYTES);
      say("probe:pbkdf", `${alg}-ok`);
      for (let run = 0; run < TIMED_RUNS; run++) {
        const start = deps.now();
        await deps.port.derive(alg, TEST_INPUT, TEST_SALT, ROUNDS, KEY_BYTES);
        say("probe:pbkdf-ms", alg, Math.max(0, Math.round(deps.now() - start)));
      }
    } catch (rejection) {
      say("probe:pbkdf", `${alg}-${errorWord(rejection)}`);
    }
  }
  say("probe:pbkdf", "done");
}

/** The debug launch hook (index.js): finds the real module and runs the probe once. Never throws. */
export function startPbkdfProbe(): void {
  if (!__DEV__) return;
  // A few seconds after launch, so the timing is not skewed by the launch's own work (the lock's first derive is a viewer's key press, later).
  setTimeout(runLater, START_DELAY_MS);
}

/** How long after launch the probe runs. */
export const START_DELAY_MS = 3000;

function runLater(): void {
  let deps: PbkdfProbeDeps = { digestNames: null, port: null, now: Date.now };
  try {
    const kc = require("@amazon-devices/keplercrypto") as typeof KeplerCrypto;
    const crypto = new kc.Crypto();
    deps = {
      digestNames: () =>
        crypto.getSupportedDigestAlgorithms().map((d) => d.name),
      port: pbkdfPortOf(kc, crypto),
      now: () =>
        typeof performance === "undefined" ? Date.now() : performance.now(),
    };
  } catch {
    // The module could not be loaded here: reported as module-absent.
  }
  runPbkdfProbe(deps, (probeStage, probeWord, probeMs) =>
    trace(probeStage, probeWord, probeMs),
  ).catch(() => undefined);
}
