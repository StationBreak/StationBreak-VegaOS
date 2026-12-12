# CRC-32 for the days file (#463, #464)

The days file (`packages/core/src/engine/lineup/persistedDays.ts`, Fire's `DaySnapshotCodec`) carries a CRC-32 over its key and
body, as Fire's does with `java.util.zip.CRC32`. `packages/core/src/primitives/crc32.ts` is that function (the zlib/PNG
polynomial). The static-noise tiles' PNG chunks use it too, so there is one copy.

## The official option, and why it does not fit

- Hermes has no `zlib` or CRC global, and the Vega packages this app depends on (`@amazon-devices/*`) give none. Node's
  `zlib.crc32` is not there on a stick, and the tests run under Node but the app does not.
- `@jellyfin/sdk` has nothing for it.

## Measured

On the Node test runner a 1.7 MB file's CRC takes a few milliseconds; the codec runs it a line at a time between pauses
(`daySnapshotCodec.test.ts` prints the numbers), so no slice of it holds the JS thread.

## When to look at it again

When Hermes or a Vega package gives a checksum (`zlib.crc32`, `CompressionStream`, a native hash). `crc32` is the one place
to replace.
