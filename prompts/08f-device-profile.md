Implement the PlaybackInfo request body of issue #8 in plain TypeScript (no dependencies, no React, no `any`). Write each file in full; do not explain first. CONVENTIONS.md is read-only.

Create exactly one file: packages/jellyfin/src/deviceProfile.ts. Port the Kotlin `DeviceProfiles.body`, `profile`, `audioCodecs`, `directPlay`, `transcoding`, `codecProfiles`, `videoProfile`, `condition`, `subtitleProfiles`, `subtitle` (DeviceProfiles.kt, read-only, given) and `PlaybackTicks.of` (given in the notes below) to TypeScript.

Imports: from "@stationbreak/core": `Codecs`, and the types `PlaybackRequest`, `UserId`, `DeviceCapabilities`, `VideoCodecSupport` (see packages/core/src/model/playback.ts and deviceCapabilities.ts, read-only, given); from "./hlsUrls": `transcodeAudio`, `profileNames` (both already exported there; do not redefine them). Add nothing to core.

Public exports:
- `export function playbackTicks(positionMillis: bigint): bigint`: the position in 100 ns ticks: a negative position is 0n, otherwise `positionMillis * 10_000n` (a millisecond is 10,000 ticks; bigint cannot overflow).
- `export function playbackInfoBody(request: PlaybackRequest, userId: UserId): string`: the request body as JSON text, with the same members in the same order and the same values as the Kotlin (including `StartTimeTicks` from `playbackTicks(request.start)`, the optional `AudioStreamIndex`/`SubtitleStreamIndex` left out when null, `direct = !request.forceTranscode`).

JSON text: `JSON.stringify` cannot write a bigint, so write a small private serializer in this file: a value is a string, boolean, bigint, a finite integer number, an array of values, or an object given as an array of `[name, value]` pairs (to keep the order). Strings through `JSON.stringify(string)`; bigint as its decimal digits; no whitespace. Do not use `JSON.stringify` on the whole body.

Sorting: where the Kotlin sorts (`.sorted()`), sort by plain UTF-16 code-unit order (`[...set].sort()` is that), NOT locale order. Where the Kotlin uses a set minus a set (`caps.audioDecoders - caps.audioPassthrough`), keep the elements of the first not in the second. `Codecs.TEXT_SUBTITLES` and `Codecs.IMAGE_SUBTITLES` are ReadonlySets in the Codecs object: iterate in their own insertion order as the Kotlin does.
Numbers in `Value` fields are written as TEXT (the Kotlin calls `.toString()`), e.g. `"1920"`; `MaxAudioChannels` in the transcoding profile is text too, `MaxStreamingBitrate` is a JSON number.
Never log, never put the user id anywhere but the `UserId` member, never include server text. Do not throw for any valid argument.

Do not touch any other file. Tests and index exports are written by the caller.
