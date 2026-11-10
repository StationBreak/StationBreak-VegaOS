// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/**
 * What the app narrows a pool by, after the rules' own exclusions (ADR-0019, ADR-0020). It is the app's narrowing, not
 * rules-format behaviour: rules format v1 knows nothing of it.
 *
 * - `open`: no narrowing, exactly the evaluation docs/rules-format.md describes.
 * - `kidsOnly`: a kid channel, only what is made for kids (`isMadeForKids`) under the kid rating table.
 * - `grownUp`: a grown-up channel, nothing a kid channel could take (`dropsFromGrownUp`: made for kids and passing the
 *   widest kid ceiling); the ladder applies. Made-for-kids items no kid channel can take stay eligible.
 */
export type PoolPolicy =
  | { readonly kind: "open" }
  | { readonly kind: "kidsOnly" }
  | { readonly kind: "grownUp" };

/** No narrowing: exactly the evaluation docs/rules-format.md describes. */
export const POOL_OPEN: PoolPolicy = Object.freeze({ kind: "open" });

/** A kid channel: only what is made for kids under the kid rating table. */
export const POOL_KIDS_ONLY: PoolPolicy = Object.freeze({ kind: "kidsOnly" });

/** A grown-up channel: nothing a kid channel could take; the ladder applies. */
export const POOL_GROWN_UP: PoolPolicy = Object.freeze({ kind: "grownUp" });
