Port rules format 4 at the rules layer (ADR-0026 part 2, plus the gate value from part 3) from Kotlin to TypeScript.
Studio fold 2 itself already exists (`packages/core/src/model/studioFold2.ts`); this task only changes the rules layer.
The engine (pool, source matcher) is NOT part of this task.

Read-only context: `.aider-ctx/rules2a.diff` (the Kotlin source diff), `.aider-ctx/StudioFold2Gate.kt` (the gate at its
current value), `.aider-ctx/rules2a-tests.diff` (the Kotlin test diffs), `.aider-ctx/StudioFold2FormatTest.kt`,
`.aider-ctx/UpgradeV4VectorsTest.kt`.

## Source edits

1. NEW `packages/core/src/rules/studioFold2Gate.ts`: port `StudioFold2Gate.kt` as
   `export const STUDIO_FOLD_2_GATE = { FORMAT_VERSION: 4, WRITES_FORMAT_4: true } as const;` with the Kotlin comments
   (keep the 2026-11-13 note as written). First line: the SPDX line used by every file in the repo.
2. `packages/core/src/rules/vocabulary.ts`: `SUPPORTED_FORMAT_VERSION: 4`, and the comment changes from the diff.
3. `packages/core/src/rules/types.ts` (TypeScript functions over the `ChannelRules` type, not methods):
   - the "Only format versions 1 to 3 can be held" message becomes "1 to 4", and the doc comments as in the diff;
   - `usesStudios(rules)`: true when `rules.sources` has a studio source, the effective exclusions have a studio source,
     or `rules.filters?.studios` is not null/undefined (look at how the existing code names the source kinds and the
     effective exclusions; reuse the existing helpers);
   - `matchesStudiosByFold2(rules)`: `rules.formatVersion >= STUDIO_FOLD_2_GATE.FORMAT_VERSION`;
   - `writeVersion(rules, previousVersion: number | null = rules.formatVersion, gatePassed = STUDIO_FOLD_2_GATE.WRITES_FORMAT_4)`
     exactly as the Kotlin `when`;
   - `normalised(rules, gatePassed = STUDIO_FOLD_2_GATE.WRITES_FORMAT_4)` returns
     `withVersion(rules, writeVersion(rules, rules.formatVersion, gatePassed))`;
   - `upgradedToStudioFold2(rules, gatePassed = ...)` exactly as the Kotlin.
   Export the new functions (and re-export them from `packages/core/src/index.ts` next to `normalised` if that is
   exported there).
4. `packages/core/src/rules/reader.ts`: nothing to do if it already gates on `RULES_LIMITS.SUPPORTED_FORMAT_VERSION`
   (check; a version-4 file must now read as supported).

## Test edits

- Mirror `.aider-ctx/rules2a-tests.diff` in the Vega twins: `packages/core/src/rules/__tests__/formatVersionGate.test.ts`,
  `v2Types.test.ts`, `v3Compatibility.test.ts`, `invariants.test.ts` (same changes, existing style).
- NEW `packages/core/src/rules/__tests__/studioFold2Format.test.ts`: port `StudioFold2FormatTest.kt`, skipping only
  cases about the engine's pool or source matching (say so in a comment naming each skipped Kotlin test).
- NEW `packages/core/src/rules/__tests__/upgradeV4Vectors.test.ts`: port `UpgradeV4VectorsTest.kt`, loading
  `upgrade-v4.json` with `loadVectorFile` from `../../testing/vectors` (shape: `{ cases: { name: string; operation:
  string; input: object; beforeGate: object; afterGate: object }[] }`; read the Kotlin test for what each operation
  does and how input/expected are compared, e.g. through the reader and writer). `test.each` by case name.

New test files start with the SPDX line, then `// Ported from <Name>.kt.`. Never `toBe(x, message)`. TypeScript strict,
no `any`. Synthetic data only.
