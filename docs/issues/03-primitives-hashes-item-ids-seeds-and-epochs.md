# #3 Primitives: hashes, item IDs, seeds and epochs

Mirror of GitHub issue #3 (the GitHub issue is the tracker; this copy is for tools without GitHub access).

**Goal:** the building blocks every lineup depends on, matching the vectors bit for bit.

Spec: `docs/rules-format.md` → Primitives, Item IDs, Seed, Timing, Building the schedule → Epochs and `seed_n`.
Kotlin: `core/model/src/commonMain/.../ordering/{SplitMix64,Fnv1a64}.kt`, `CanonicalId.kt`, `Seed.kt`,
`core/scheduler/src/commonMain/.../Epochs.kt`.

Vector files (every case must pass):
- `splitmix64.json`, `fnv1a64.json`
- `canonical-id.json` (normalised vs strict)
- `epoch-math.json` (floor toward negative infinity, negative epochs)
- `epoch-seed.json` (negative `n` as two's complement)
- `auto-seed.json` (automatic channel seeds; genre names hashed as exact UTF-8 bytes)

Also "Verify your client" items 2, 3, 4, 5, 6, 11 and 12 as named tests.

**Done when:** all six vector files pass in CI with `npm test` (Jest under Node).
