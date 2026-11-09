Implement issue #3 of this repo (text in docs/issues/, file starting with its number): "Primitives: hashes, item IDs, seeds and epochs".
Follow CONVENTIONS.md. Use the 64-bit representation recorded in docs/spikes/64bit.md (issue #2).

Spec (read-only): ../stationbreaktv/docs/rules-format.md, sections Primitives, Item IDs, Seed, Timing, and
"Epochs and seed_n" under Building the schedule.
Kotlin reference (read-only): core/model/.../ordering/SplitMix64.kt, Fnv1a64.kt, CanonicalId.kt, Seed.kt,
core/scheduler/.../Epochs.kt.

Work one vector file at a time, test first, in this order, committing after each passes:
1. splitmix64.json  2. fnv1a64.json  3. canonical-id.json (both normalised and strict)
4. epoch-math.json  5. epoch-seed.json  6. auto-seed.json
Each test loops over every case in the file and reports the failing case's index and inputs.
Then add the "Verify your client" items 2, 3, 4, 5, 6, 11 and 12 as separately named tests.

Never edit a vector file. If a case fails and you cannot see why after two attempts, stop and report the case,
your output and the expected value. Do not start any other issue.
