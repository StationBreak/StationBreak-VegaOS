// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/** What a `SecretStore` call returns: a value, or a failure, which carries nothing (there is nothing safe to say). */
export type SecretStoreResult<T> =
  | { readonly kind: "success"; readonly value: T }
  | { readonly kind: "failure" };

/** A successful secret-store result. */
export function secretStoreSuccess<T>(value: T): SecretStoreResult<T> {
  return { kind: "success", value };
}

/** The one failed secret-store result: a failure carries no value. */
export const SECRET_STORE_FAILURE = { kind: "failure" } as const;

/** True when [result] is successful. */
export function isSecretStoreSuccess<T>(
  result: SecretStoreResult<T>,
): result is { readonly kind: "success"; readonly value: T } {
  return result.kind === "success";
}

/**
 * A minimal async store of opaque secret strings by key (F0.3 S0.3.2). The Keystore-backed implementation is F0.4's.
 *
 * F0.4's contract: no call throws for a storage fault; it returns [SECRET_STORE_FAILURE], which callers read as
 * "treat as signed out for now" and never as a reason to wipe. Any failure routes to sign in again. There is no
 * plaintext fallback: an implementation that can't encrypt fails instead of writing the value some other way.
 * Values are secrets: nothing may log them.
 */
export interface SecretStore {
  save(key: string, value: string): Promise<SecretStoreResult<void>>;

  /** A successful result with null when the key holds nothing. */
  load(key: string): Promise<SecretStoreResult<string | null>>;

  clear(key: string): Promise<SecretStoreResult<void>>;
}

/**
 * The test double used by the Kotlin tests: an ordinary map, with switches for a load or save fault. Only successful
 * saves are recorded in `writtenKeys`; `snapshot` returns a copy.
 */
export class InMemorySecretStore implements SecretStore {
  private readonly values = new Map<string, string>();

  readonly writtenKeys: string[] = [];

  failLoad = false;

  failSave = false;

  async save(key: string, value: string): Promise<SecretStoreResult<void>> {
    if (this.failSave) return SECRET_STORE_FAILURE;
    this.values.set(key, value);
    this.writtenKeys.push(key);
    return secretStoreSuccess(undefined);
  }

  async load(key: string): Promise<SecretStoreResult<string | null>> {
    if (this.failLoad) return SECRET_STORE_FAILURE;
    const held = this.values.get(key);
    return secretStoreSuccess(held === undefined ? null : held);
  }

  async clear(key: string): Promise<SecretStoreResult<void>> {
    this.values.delete(key);
    return secretStoreSuccess(undefined);
  }

  snapshot(): ReadonlyMap<string, string> {
    return new Map(this.values);
  }
}
