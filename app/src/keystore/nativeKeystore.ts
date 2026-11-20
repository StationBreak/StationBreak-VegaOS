// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { KeplerTurboModule } from "@amazon-devices/keplerscript-turbomodule-api";
import { TurboModuleRegistry } from "@amazon-devices/keplerscript-turbomodule-api";
import {
  KEYSTORE_ERROR_CODES,
  KEYSTORE_MODULE_NAME,
  KEYSTORE_STATUS_VALUES,
  type KeystoreErrorCode,
} from "./keystoreContract";

// The TS side of the native keystore module (docs/design/secret-store.md §5). The module itself is PR B; until it is
// linked, `findKeystoreNative` returns null and the session store keeps nothing (§4).

/** What `available()` reports: the contract version it speaks, whether a usable keystore is there, and its level. */
export interface KeystoreAvailability {
  readonly contract: number;
  readonly status: (typeof KEYSTORE_STATUS_VALUES)[number];
  /** A fixed word: "tee", "software" or "none". */
  readonly level: string;
}

export interface SealedBytes {
  readonly ivB64: string;
  readonly ctB64: string;
  /** True when the key did not exist and this call created it. */
  readonly created: boolean;
}

/** The native module's methods. Every one rejects with a `KeystoreErrorCode` as its message, and nothing else. */
export interface KeystoreNative extends KeplerTurboModule {
  available(): Promise<KeystoreAvailability>;
  /** Seals `plainB64` with `aadB64` under the app's key, creating the key first when there is none. */
  seal(plainB64: string, aadB64: string): Promise<SealedBytes>;
  open(ivB64: string, ctB64: string, aadB64: string): Promise<string>;
  deleteKey(): Promise<void>;
}

/** The linked module, or null when the build does not have it. Never throws. */
export function findKeystoreNative(): KeystoreNative | null {
  try {
    return (
      TurboModuleRegistry.get<KeystoreNative>(KEYSTORE_MODULE_NAME) ?? null
    );
  } catch {
    return null;
  }
}

/**
 * The longest a native call may take before it counts as `failed`. A placeholder until the device check measures seal,
 * open and the probe on the floor stick (design §7, check 9).
 */
export const NATIVE_TIMEOUT_MS = 5_000;

export type NativeResult<T> =
  | { readonly kind: "ok"; readonly value: T }
  | { readonly kind: "error"; readonly code: KeystoreErrorCode };

/** The code a rejection carries, or `failed`. Reads only a message that is exactly a code: nothing else is kept. */
function codeOf(rejection: unknown): KeystoreErrorCode {
  const message =
    typeof rejection === "object" && rejection !== null
      ? (rejection as { message?: unknown }).message
      : undefined;
  return (KEYSTORE_ERROR_CODES as readonly unknown[]).includes(message)
    ? (message as KeystoreErrorCode)
    : "failed";
}

/**
 * The module's calls as results. Every call is raced against `timeoutMs`; a timeout is `failed` and a late answer is
 * dropped (a late rejection is caught). A rejection or a throw becomes its code; the error object itself is never
 * returned, rethrown, logged or traced, since its text is the module's and could hold anything.
 */
export class KeystoreCalls {
  constructor(
    private readonly native: KeystoreNative,
    private readonly timeoutMs: number = NATIVE_TIMEOUT_MS,
  ) {}

  available(): Promise<NativeResult<KeystoreAvailability>> {
    return this.call(() => this.native.available());
  }

  seal(plainB64: string, aadB64: string): Promise<NativeResult<SealedBytes>> {
    return this.call(() => this.native.seal(plainB64, aadB64));
  }

  open(
    ivB64: string,
    ctB64: string,
    aadB64: string,
  ): Promise<NativeResult<string>> {
    return this.call(() => this.native.open(ivB64, ctB64, aadB64));
  }

  deleteKey(): Promise<NativeResult<void>> {
    return this.call(() => this.native.deleteKey());
  }

  private call<T>(start: () => Promise<T>): Promise<NativeResult<T>> {
    let running: Promise<NativeResult<T>>;
    try {
      running = Promise.resolve(start()).then(
        (value): NativeResult<T> => ({ kind: "ok", value }),
        (rejection: unknown): NativeResult<T> => ({
          kind: "error",
          code: codeOf(rejection),
        }),
      );
    } catch (thrown) {
      return Promise.resolve({ kind: "error", code: codeOf(thrown) });
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<NativeResult<T>>((resolve) => {
      timer = setTimeout(
        () => resolve({ kind: "error", code: "failed" }),
        this.timeoutMs,
      );
    });
    return Promise.race([running, timeout]).finally(() => clearTimeout(timer));
  }
}
