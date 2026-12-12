# Blockers before custom channels or lineup persistence (#90, #232; found in the #222 reviews)

The app creates no custom channel, and `app/src/noCustomChannels.test.ts` fails the moment it starts to (any `"custom"` literal
outside `guide/channelBox.ts`, `addCustom`/`replaceCustom`/`customSource`, a new storage write or a new storage key). Since #463
the app stores the planned lineup on the device as the Fire app does (owner decision #232: the v5 file with the viewer's marks;
`app/src/lineup/`), and the guard allows that one file, `lineup/lineupFileStore.ts`, under the one key family
`stationbreak.lineup.v1.`. CatalogRenumbering is ported (`packages/core/src/engine/lineup/catalogRenumbering.ts`, run by the
planner's refresh), but these findings from its reviews are **not resolved**. A stored lineup makes them reachable without #90: the
planner's refresh turns a starter whose recipe left the catalog into a custom channel, and that channel is now kept in the file.
Each must be decided and fixed, with a test, in or before the PR that lifts the custom-channel part of the guard (and, for what the
refresh can already make, as soon as possible).

(a) **A stuck old kid custom fails open to PG, not closed.** A custom channel that was a kid channel before catalog 8 and
cannot move because the Kids band is full stays at 34 to 99. It is not a kid channel (kid status is by number), so it loses the
kids-only pool policy and keeps only the PG ceiling: it can air grown-up titles up to PG, and unrated `Approved`. The reference
has the same limit. Before #90 or #232: make it fail closed (shelve it, keeping its number reserved, or carry an explicit kid
marker on the channel).

(b) **A moved custom with an override keeps a hidden default at 34 to 99.** The move rewrites only the override; the default
stays, and `heldNumbers` does not count a moved custom's numbers. Clearing the override later puts a former kid channel back at
the custom policy at that default, and it can share a live number with a Family starter there. The reset path must re-run the
move and the collision check, or the default must move into the Kids band as a deliberate, tested divergence from the reference.

(c) **`isPgCapped` over-caps genuine custom channels at 34 to 99 made after catalog 8.** The cap is by number, so a Family or
Teen custom channel the viewer builds later is held to PG although it never was a kid channel. Revisit in #90, for example by
gating the cap on the channel's origin (a migrated or recipe-gone channel, not a new one).

Not blockers, for the record: a starter with no free number is shelved with no default and is never renumbered again (the
reference does the same); old kid customs take first-free Kids numbers in input order (the reference does the same). The
four reference-side notes for the owner are on #222.
