Implement issue #2 of this repo (text in docs/issues/, file starting with its number), a spike. Follow CONVENTIONS.md. The issue text:

**Goal:** decide how the port does unsigned 64-bit arithmetic, with numbers from a device.

The core will use `bigint` for unsigned 64-bit maths. Confirm it is usable on the device:

1. Implement `splitmix64` and `fnv1a64` with `bigint` + `BigInt.asUintN(64, …)`.
2. Run them against every case in `splitmix64.json` and `fnv1a64.json` under Node and inside the Vega app on a
   real Fire TV Stick (not the Vega Virtual Device).
3. Time 100,000 `splitmix64` calls on the device, with `bigint` and with a two-32-bit-halves version.
4. Sort 10,000 synthetic items by a 64-bit key (hash-keyed ordering, ADR-0002 §3) on the device.

Record results in `docs/spikes/64bit.md`. Use `bigint` unless it fails a vector on the device or is more than 5×
slower than halves. If step 4 takes longer than ~3 s, flag it on this issue.
Fallback if parity work stalls later: compile the Kotlin core to JS (Kotlin/JS) instead of hand-porting; note it,
do not do it.

This is a spike: code may be thrown away. Only the decision and the measurements must survive.

Put spike code under `spike/64bit/` with a script that runs the vector checks and timings headless, and a way to run the same checks on the device that prints results to the debug console. Write `docs/spikes/64bit.md` with a results table left blank for the device numbers; a human runs it on the device and fills them in. Do not start any other issue.
