// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  checkDeviceCapabilities,
  checkPlaybackRequest,
  checkUserId,
  checkVideoCodecSupport,
  Codecs,
  type DeviceCapabilities,
  type PlaybackRequest,
  type UserId,
  type VideoCodecSupport,
} from "@stationbreak/core";
import { profileNames, transcodeAudio } from "./hlsUrls";

/**
 * A JSON value as this file's own serializer takes it. `JSON.stringify` cannot write a bigint (a 64-bit
 * `StartTimeTicks`), so the body is written by hand; an object is a [JsonObject] so its members keep the Kotlin's
 * order, which a plain object literal would not promise.
 */
type JsonValue =
  string | boolean | bigint | number | readonly JsonValue[] | JsonObject;

/** A JSON object as its members in order, so the serializer writes them in the order they were added. */
class JsonObject {
  private readonly fields: (readonly [string, JsonValue])[] = [];

  member(name: string, value: JsonValue): void {
    this.fields.push([name, value]);
  }

  entries(): readonly (readonly [string, JsonValue])[] {
    return this.fields;
  }
}

/** `value` as JSON text: no whitespace, strings through `JSON.stringify`, a bigint as its decimal digits. */
function writeJson(value: JsonValue): string {
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "number") {
    // NaN, Infinity and a fraction are not what the server's integer fields read; the Kotlin's `Int` can't hold them.
    if (!Number.isSafeInteger(value)) {
      throw new RangeError(
        "A number in the request body is not a whole number",
      );
    }
    return String(value);
  }
  if (value instanceof JsonObject) return writeMembers(value.entries());
  // `Array.from` fills any hole, so a sparse array can never write `[,]`.
  return `[${Array.from(value, writeJson).join(",")}]`;
}

function writeMembers(
  members: readonly (readonly [string, JsonValue])[],
): string {
  const parts: string[] = [];
  for (const [name, value] of members) {
    parts.push(`${JSON.stringify(name)}:${writeJson(value)}`);
  }
  return `{${parts.join(",")}}`;
}

/** Plain UTF-16 code-unit order, as the Kotlin's `.sorted()` on strings is; never locale order. */
function sorted(values: Iterable<string>): readonly string[] {
  return [...values].sort();
}

/** The elements of `first` that are not in `second` (the Kotlin's set minus set). */
function difference(
  first: ReadonlySet<string>,
  second: ReadonlySet<string>,
): readonly string[] {
  const out: string[] = [];
  for (const value of first) {
    if (!second.has(value)) out.push(value);
  }
  return out;
}

/**
 * `positionMillis` in 100 ns ticks, the server's own unit for `StartTimeTicks`. A position before the item's
 * beginning is the beginning, and one past the largest signed 64-bit value is that value. A millisecond is 10,000 ticks.
 */
export function playbackTicks(positionMillis: bigint): bigint {
  if (positionMillis < 0n) return 0n;
  const ticks = positionMillis * 10_000n;
  return ticks > MAX_TICKS ? MAX_TICKS : ticks;
}

/** The server reads `StartTimeTicks` as a signed 64-bit integer; the Kotlin's nanosecond `Duration` caps there too. */
const MAX_TICKS = 2n ** 63n - 1n;

/**
 * The `PlaybackInfo` request body: the device profile built from what the player's probe found, plus the start and the
 * choices (spec 13). Nothing in it is a credential. A null track index is left out so the server applies the user's
 * own preferences, which it can only do for the `UserId` sent here.
 */
export function playbackInfoBody(
  request: PlaybackRequest,
  userId: UserId,
): string {
  // Plain objects built by hand skip the factories' checks: run them here, so a codec name with a `,` or `|` or a
  // bad id can't add entries to the server's split lists.
  checkPlaybackRequest(request);
  checkDeviceCapabilities(request.capabilities);
  for (const support of request.capabilities.videoCodecs) {
    checkVideoCodecSupport(support);
  }
  checkUserId(userId);
  const caps = request.capabilities;
  const direct = !request.forceTranscode;
  const body = new JsonObject();
  body.member("UserId", userId.value);
  body.member("StartTimeTicks", playbackTicks(request.start));
  if (request.audioIndex !== null) {
    body.member("AudioStreamIndex", request.audioIndex);
  }
  if (request.subtitleIndex !== null) {
    body.member("SubtitleStreamIndex", request.subtitleIndex);
  }
  body.member("MaxStreamingBitrate", caps.maxStreamingBitrate);
  body.member("EnableDirectPlay", direct);
  body.member("EnableDirectStream", direct);
  body.member("EnableTranscoding", true);
  body.member("AllowVideoStreamCopy", direct);
  body.member("AllowAudioStreamCopy", true);
  body.member("AutoOpenLiveStream", false);
  body.member("DeviceProfile", profile(caps));
  return writeJson(body);
}

function profile(caps: DeviceCapabilities): JsonObject {
  const entry = new JsonObject();
  entry.member("Name", "StationBreak");
  entry.member("MaxStreamingBitrate", caps.maxStreamingBitrate);
  entry.member("DirectPlayProfiles", directPlay(caps));
  entry.member("TranscodingProfiles", [transcoding(caps)]);
  entry.member("ContainerProfiles", []);
  entry.member("CodecProfiles", codecProfiles(caps));
  entry.member("SubtitleProfiles", subtitleProfiles());
  return entry;
}

/** Every audio codec the device can play: decoded itself or passed through to the sink. */
function audioCodecs(caps: DeviceCapabilities): readonly string[] {
  return sorted(new Set([...caps.audioDecoders, ...caps.audioPassthrough]));
}

function directPlay(caps: DeviceCapabilities): readonly JsonValue[] {
  const profiles: JsonValue[] = [];
  if (caps.containers.size > 0 && caps.videoCodecs.length > 0) {
    const entry = new JsonObject();
    entry.member("Container", sorted(caps.containers).join(","));
    entry.member("Type", "Video");
    entry.member(
      "VideoCodec",
      caps.videoCodecs.map((support) => support.codec).join(","),
    );
    entry.member("AudioCodec", audioCodecs(caps).join(","));
    profiles.push(entry);
  }
  return profiles;
}

function transcoding(caps: DeviceCapabilities): JsonObject {
  const entry = new JsonObject();
  entry.member("Container", Codecs.TS);
  entry.member("Type", "Video");
  entry.member("Protocol", "hls");
  entry.member("VideoCodec", Codecs.H264);
  entry.member("AudioCodec", transcodeAudio(caps));
  entry.member("Context", "Streaming");
  entry.member("MaxAudioChannels", String(caps.maxAudioChannels));
  entry.member("BreakOnNonKeyFrames", true);
  return entry;
}

function codecProfiles(caps: DeviceCapabilities): readonly JsonValue[] {
  const profiles: JsonValue[] = [];
  for (const support of caps.videoCodecs) profiles.push(videoProfile(support));
  const limited = sorted(difference(caps.audioDecoders, caps.audioPassthrough));
  if (limited.length > 0) {
    const entry = new JsonObject();
    entry.member("Type", "VideoAudio");
    entry.member("Codec", limited.join(","));
    entry.member("Conditions", [
      condition(
        "LessThanEqual",
        "AudioChannels",
        String(caps.maxAudioChannels),
      ),
    ]);
    profiles.push(entry);
  }
  return profiles;
}

function videoProfile(support: VideoCodecSupport): JsonObject {
  const entry = new JsonObject();
  entry.member("Type", "Video");
  entry.member("Codec", support.codec);
  const conditions: JsonValue[] = [];
  if (support.profiles.size > 0) {
    conditions.push(
      condition("EqualsAny", "VideoProfile", profileNames(support).join("|")),
    );
  }
  if (support.maxLevel !== null) {
    conditions.push(
      condition("LessThanEqual", "VideoLevel", String(support.maxLevel)),
    );
  }
  conditions.push(
    condition("LessThanEqual", "Width", String(support.maxWidth)),
  );
  conditions.push(
    condition("LessThanEqual", "Height", String(support.maxHeight)),
  );
  conditions.push(
    condition("LessThanEqual", "VideoBitDepth", String(support.maxBitDepth)),
  );
  entry.member("Conditions", conditions);
  return entry;
}

function condition(kind: string, property: string, value: string): JsonObject {
  const entry = new JsonObject();
  entry.member("Condition", kind);
  entry.member("Property", property);
  entry.member("Value", value);
  entry.member("IsRequired", true);
  return entry;
}

function subtitleProfiles(): readonly JsonValue[] {
  const profiles: JsonValue[] = [];
  for (const format of Codecs.TEXT_SUBTITLES) {
    profiles.push(subtitle(format, "Embed"));
  }
  profiles.push(subtitle("vtt", "External"));
  for (const format of Codecs.IMAGE_SUBTITLES) {
    profiles.push(subtitle(format, "Encode"));
  }
  return profiles;
}

function subtitle(format: string, method: string): JsonObject {
  const entry = new JsonObject();
  entry.member("Format", format);
  entry.member("Method", method);
  return entry;
}
