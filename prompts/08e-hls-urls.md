Implement the stream URL builder of issue #8 in plain TypeScript (no dependencies, no React, no `any`, no `URL` class). Write each file in full; do not explain first. CONVENTIONS.md is read-only.

Create exactly one file: packages/jellyfin/src/hlsUrls.ts. Port the Kotlin `HlsUrls` class (HlsUrls.kt, read-only, given) and `DeviceProfiles.transcodeAudio` (DeviceProfiles.kt, read-only, given) to TypeScript. Import from "@stationbreak/core": `serverAddressBaseUrl`, `Codecs`, and the types `ServerAddress`, `ItemId`, `MediaSource`, `MediaSourceId`, `MediaStreamInfo`, `PlaySessionId`, `DeviceCapabilities`, `StreamUrls` (the interface in packages/core/src/model/playback.ts, read-only, given: implement it exactly). Add nothing to core.

Public exports:
- `export function transcodeAudio(caps: DeviceCapabilities): string`: `aac` first, then the passthrough codecs sorted (plain code-unit order, not locale), comma-joined.
- `export class HlsUrls implements StreamUrls` with `constructor(address: ServerAddress, item: ItemId, playSession: PlaySessionId | null)` and the three methods `original`, `hls`, `subtitle`, producing the same paths, query parameter NAMES and values as the Kotlin (same order too).

How to build URLs (no URL class: Hermes may lack a full one):
- Start from `serverAddressBaseUrl(address)` (it already ends without a slash and includes any subpath).
- Path segments: `encodeURIComponent(segment)`, joined with `/`. A segment that is `.` or `..` (an item id or media source id) must throw a `RangeError` with a fixed message that does NOT include the id (the Kotlin `require` does this); this applies to every id used as a path segment, including `source.value` in `subtitle`, where the Kotlin returns null instead (copy the Kotlin per method).
- Query: `name=value` pairs, each side through `encodeURIComponent`, joined with `&`, after a `?`. Numbers are formatted with `String(n)`; booleans as `True`/`False` exactly where the Kotlin writes them (`AllowVideoStreamCopy` uses Kotlin's `Boolean.toString()`, which is lower-case `true`/`false`; `BreakOnNonKeyFrames` is the literal text `True`): copy each value literally from the Kotlin.
- The `h264` capability is `caps.videoCodecs.find(v => v.codec === Codecs.H264)`. `profileNames(it)` in the Kotlin is a helper in DeviceProfiles.kt: port it as a non-exported function, with profile names sorted by plain code-unit order, spaces removed.
- `AUDIO_RESERVE = 192_000`; `VideoBitrate` is `Math.max(maxStreamingBitrate - AUDIO_RESERVE, 1)`.
- Never put a token, user id, device id or any credential in a URL; the Kotlin does not, and neither may this.
- Never include server text or an id in a thrown error message.

Do not touch any other file. Tests and index exports are written by the caller.
