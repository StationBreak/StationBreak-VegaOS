Port studio fold 2 (ADR-0026 part 1) from Kotlin to TypeScript. Two NEW files, plus one small edit.

## 1. NEW `packages/core/src/model/studioFold2.ts`

A faithful port of `.aider-ctx/StudioFold2.kt` (read-only). Keep every table exactly as in the Kotlin (same code-point
ranges, same order, same comments). Export:

- `studioKey2(text: string): string` (Kotlin `studioKey2`)
- `studioKeys2(names: readonly string[]): readonly string[]` (Kotlin `studioKeys2`: keys, empty keys dropped)
- `isRemovedByStudioKey2(cp: number): boolean`, `isGapForStudioKey2(cp: number): boolean`,
  `isLatinForStudioKey2(cp: number): boolean` (Kotlin `internal`; exported for the tests)

Rules:
- Work on code points, decoding surrogate pairs exactly as the Kotlin does (a lone surrogate is handled as the Kotlin
  handles it). Do not use `String.prototype.normalize`, regex `\p{...}`, `toLowerCase`, `toUpperCase` or any
  platform Unicode table: only the fixed tables, like the Kotlin.
- Kotlin `IntRange` lists become `readonly (readonly [number, number])[]` (inclusive bounds).
- Use `String.fromCodePoint` / `codePointAt` or manual surrogate math, matching the Kotlin result.
- First line: `// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore`
- A comment at the top: `// Ported from StudioFold2.kt (ADR-0026, studio fold 2).`

## 2. NEW `packages/core/src/model/__tests__/studioFold2Vectors.test.ts`

Port `.aider-ctx/StudioFold2Test.kt` (read-only) to Jest. Load the vectors with the existing helper:

```ts
import { loadVectorFile } from "../../testing/vectors";
const file = loadVectorFile<File>("studio-fold-2.json");
```

The file's shape: `{ sets: { S, B, G, L: [string, string][]; D: { fold1Dropped, defaultIgnorable, extra: [string, string][] } }; vectors: { name: string; input: string; fold1: string; key: string }[] }`.
Each range is a pair of 4-to-6-digit uppercase hex strings, inclusive (for example `["2000", "200A"]`); parse with
`parseInt(x, 16)`. The Kotlin test reads the same fields. For every vector: `studioKey2(input)` equals `key`, and the existing fold 1
(`foldNameAscii(cleanStudioName(input))`, both from `../nameFold`) equals `fold1`. Port every other test in the Kotlin
file too (set tables agree with the file's `sets`, the property tests). For the Kotlin's seeded `Random`, use a small
deterministic generator in the test (for example a 32-bit xorshift with a fixed seed); the exact random sequence does
not need to match Kotlin's, the property must hold.

Use `expect(...).toBe(...)` / `toEqual`. Never `toBe(x, message)` (Jest ignores the message). Put the vector name in
the test name or use `test.each`, so a failure says which vector.

First line: the same SPDX line. Second: `// Ported from StudioFold2Test.kt.`

## 3. EDIT `packages/core/src/model/nameFold.ts`

Port the Kotlin `NameFolds.ofStudios2` from `.aider-ctx/NameFold.diff` into the existing `NameFolds` class: a
`studioKeyLists` map, and `ofStudios2(list)` that returns `ofStudios(list)` itself when the keys equal it
element-for-element, otherwise the keys, each shared through the existing `names` map (as the Kotlin
`names.getOrPut(it) { it }`). Import `studioKeys2` from `./studioFold2`. Change nothing else in the file.

## Rules
- TypeScript strict, no `any`. Match the style of `nameFold.ts`.
- Synthetic data only. Do not edit any file other than these three.
