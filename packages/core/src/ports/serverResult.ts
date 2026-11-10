// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { MediaServerError } from "./mediaServerError";

/** What a `MediaServer` call returns: a value, or a typed [MediaServerError]. Calls don't throw for server problems. */
export type ServerResult<T> =
  | { readonly kind: "ok"; readonly value: T }
  | { readonly kind: "failure"; readonly error: MediaServerError };

/** A successful result. */
export function ok<T>(value: T): ServerResult<T> {
  return { kind: "ok", value };
}

/** A failed result. */
export function failure(error: MediaServerError): ServerResult<never> {
  return { kind: "failure", error };
}

/** True when [result] is successful. */
export function isOk<T>(
  result: ServerResult<T>,
): result is { readonly kind: "ok"; readonly value: T } {
  return result.kind === "ok";
}

/** True when [result] is a failure. */
export function isFailure<T>(
  result: ServerResult<T>,
): result is { readonly kind: "failure"; readonly error: MediaServerError } {
  return result.kind === "failure";
}

/** The value of a successful [result], or null. */
export function getOrNull<T>(result: ServerResult<T>): T | null {
  return result.kind === "ok" ? result.value : null;
}

/** The error of a failed [result], or null. */
export function errorOrNull(
  result: ServerResult<unknown>,
): MediaServerError | null {
  return result.kind === "failure" ? result.error : null;
}

/** Transforms a successful [result]'s value, keeping a failure as it is. */
export function map<T, R>(
  result: ServerResult<T>,
  transform: (value: T) => R,
): ServerResult<R> {
  return result.kind === "ok" ? ok(transform(result.value)) : result;
}

/** Chains another result from a successful [result]'s value, keeping a failure as it is. */
export function flatMap<T, R>(
  result: ServerResult<T>,
  transform: (value: T) => ServerResult<R>,
): ServerResult<R> {
  return result.kind === "ok" ? transform(result.value) : result;
}
