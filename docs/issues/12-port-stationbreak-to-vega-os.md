# #12 Port StationBreak to Vega OS

Mirror of GitHub issue #12 (the GitHub issue is the tracker; this copy is for tools without GitHub access).

Tracking issue for the Vega OS port (TypeScript / React Native for Vega).

Reference: `StationBreak/stationbreaktv` at `9949f6e4` (see `REFERENCE_COMMIT`). Rules for every change:
`CONVENTIONS.md`.

The order matters: nothing above the primitives is trusted until the vectors pass, the Jellyfin client can start in
parallel with the engine, but live TV waits until the scheduler's whole-day vectors pass.

- [ ] #1 Scaffold, toolchain, CI and the reference checkout
- [ ] #2 Spike: 64-bit maths and the speed budget on a real device
- [ ] #3 Primitives: hashes, item IDs, seeds and epochs
- [ ] #4 Rules files v1–v3: strict JSON reader, schema, version gate, rating ladder
- [ ] #5 The pool: which items a channel's rules select
- [ ] #6 Scheduler: play orders, runs and whole days
- [ ] #7 Engine: starter catalog, planner, curation, holds and leftovers
- [ ] #8 Jellyfin client: sign-in, libraries, items, stream URLs
- [ ] #9 Live TV: tune at offset, flipping, banner, dead items, reporting
- [ ] #10 Guide
- [ ] #11 Agreement check: the same lineup as the Fire TV app

Out of scope for now: channel management and the channel builder, library settings and the rest-of-today repair
(ADR-0025), warm-decoder flipping (ADR-0024), store listing.
