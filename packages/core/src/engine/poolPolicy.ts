// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/**
 * What the app narrows a pool by, after the rules' own exclusions (ADR-0019, ADR-0020). It is the app's narrowing, not
 * rules-format behaviour: rules format v1 knows nothing of it.
 *
 * - `open`: no narrowing, exactly the evaluation docs/rules-format.md describes (the reference the pool vectors hold).
 * - `custom`: a custom channel outside the Kids band: the rules-format evaluation, except that under a ceiling `Approved`
 *   is unrated and fails it (`kid-hold-6`, ADR-0028).
 * - `kidsOnly`: a kid channel, only the kids tier (`admits`) under the kid ceiling.
 * - `grownUp`: a grown-up channel, nothing a kid channel could take (`dropsFromGrownUp`: the kids tier); the ladder
 *   applies, with `Approved` unrated as under `custom`. Made-for-kids items no kid channel can take stay eligible.
 */
export type PoolPolicy =
  | { readonly kind: "open" }
  | { readonly kind: "custom" }
  | { readonly kind: "kidsOnly" }
  | { readonly kind: "grownUp" };

/**
 * Whether the policy reads `Approved` as unrated (`kid-hold-6`, ADR-0028): every app policy does, and only `open` (the
 * rules-format evaluation) does not. The one place that decides it; the switch is exhaustive, so a new kind fails to compile
 * until it says, and an unknown one at run time throws.
 */
export function approvedIsUnrated(policy: PoolPolicy): boolean {
  switch (policy.kind) {
    case "open":
      return false;
    case "custom":
    case "kidsOnly":
    case "grownUp":
      return true;
    default: {
      const unhandled: never = policy;
      throw new Error(`Unknown pool policy: ${JSON.stringify(unhandled)}`);
    }
  }
}

/** No narrowing: exactly the evaluation docs/rules-format.md describes (the reference the pool vectors hold). */
export const POOL_OPEN: PoolPolicy = Object.freeze({ kind: "open" });

/** A custom channel outside the Kids band: the rules-format evaluation, with `Approved` unrated under a ceiling. */
export const POOL_CUSTOM: PoolPolicy = Object.freeze({ kind: "custom" });

/** A kid channel: only the kids tier under the kid ceiling. */
export const POOL_KIDS_ONLY: PoolPolicy = Object.freeze({ kind: "kidsOnly" });

/** A grown-up channel: nothing a kid channel could take; the ladder applies. */
export const POOL_GROWN_UP: PoolPolicy = Object.freeze({ kind: "grownUp" });
