# 64-bit Arithmetic Spike Results

## Decision Rule

Use `bigint` unless it fails a vector on the device or is more than 5× slower than halves. If sorting 10,000 items takes longer than ~3 seconds, flag it.

## Results

| Check | Node 25 (desktop) | Hermes v0.13 CLI (same desktop) | Vega Virtual Device (release build) | Fire TV Stick |
|-------|------|------|------|---------------|
| splitmix64 vectors | 14/14 | not run | 14/14 (`bigint` and halves) | not run |
| splitmix64 chain | 6/6 | same last value (`9784959338408342060`) | 6/6 | not run |
| fnv1a64 vectors | 11/11 | not run | 11/11 | not run |
| splitmix64 halves vectors | 14/14 | same last value (`902671587:4083953442`) | 14/14 | not run |
| splitmix64 100,000 calls, `bigint` (ms) | 19 | 115 | 133 | not run |
| splitmix64 100,000 calls, halves (ms) | 15 | 165 | 232 | not run |
| 10,000 fnv1a64 hashes, `bigint` (ms) | 4 to 12 | 138 | not run | not run |
| sort 10,000 items by 64-bit key (ms) | 3.2 | 21 | 20.5 | not run |

The Hermes column is the standalone `hermes` CLI from the `facebook/hermes` v0.13.0 release (built for React Native
0.75), run on a desktop CPU. It is not the engine on a Fire TV Stick and a Stick is much slower than a desktop, so
these numbers show the ratios between approaches, not what the device will do.

The Vega Virtual Device column is Vega OS's own Hermes (SDK 2.0.13986, React Native 0.83), running in the SDK's
x86_64 emulator on the same desktop, from a release build of the SDK's template app with `spike/64bit/checks.ts`
(results posted back to a loopback server, as in `vega-device-checks.md`). It is the device's engine and build, but
on desktop hardware, so it confirms the vectors and the ratios, not stick speed.

## Decision (provisional)

**Use `bigint`.** `BigInt` exists on this Hermes, and `bigint` is faster than the two-halves version there (115 ms
against 165 ms), so it is nowhere near the 5x line. Vega's own Hermes agrees: every vector passes and `bigint`
is 0.58x the halves' time (133 ms against 232 ms). The 10,000-item sort is 21 ms, far from the 3 s line. This stays
provisional until the same run is done on the device.

## Kotlin/JS fallback (issue text: "note it, do not do it")

The reference Kotlin core was compiled to JS for this spike (not committed; a scratch build) to see whether the
fallback is viable. It compiles unchanged and 1,222 of 1,225 of its common tests pass on Node (the other three build a
`JsonPrimitive(60.0)`, which prints as `60` on JS; real file text is read correctly). It is **not** a good production
route: on the same Hermes it is about 17x slower than `bigint` for 100,000 `splitmix64` calls (2,000 ms against
115 ms) and about 31x slower for the 10,000-item sort (650 ms against 21 ms), and the bundle is large (about 835 KB
unminified for the rules reader alone). It remains useful as a test oracle: its results for the 76 published example
files are the expected values in `packages/core/src/testing/exampleResults.ts`.

## Instructions for Device Testing

1. Bundle the following files into the app:
   - `../stationbreaktv/docs/rules-format/vectors/splitmix64.json`
   - `../stationbreaktv/docs/rules-format/vectors/fnv1a64.json`

2. Call `runOnDevice` with the loaded vector data:
   ```javascript
   import { runOnDevice } from './spike/64bit/device';
   
   // Load vector data from bundled files
   const splitmixVectors = /* loaded splitmix64.json */;
   const fnvVectors = /* loaded fnv1a64.json */;
   
   runOnDevice(splitmixVectors, fnvVectors);
   ```

3. Check the debug console for results.
