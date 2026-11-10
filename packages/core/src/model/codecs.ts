// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { ModelError } from "./types";

/**
 * The one vocabulary for codec, container and profile names. It is a neutral convention, ffmpeg's naming in lowercase
 * (`h264`, `hevc`, `eac3`, `mpeg2video`, `constrained baseline`), which is also what Jellyfin sends; it is not any
 * player's or server's own spelling. Adapters translate to and from it at their edge.
 *
 * Only the device-capability side is restricted to the known names ([DeviceCapabilities], [VideoCodecSupport]): a name
 * we don't list there is a bug in the probe. What a server reports about a file (`MediaStreamInfo.codec`) is never
 * restricted, because a server may name a codec we have never heard of: [normalize] only folds its case.
 */

const H264 = "h264";
const HEVC = "hevc";
const VP9 = "vp9";
const AV1 = "av1";
const MPEG2 = "mpeg2video";
const MPEG4 = "mpeg4";
const VC1 = "vc1";

const AAC = "aac";
const MP3 = "mp3";
const AC3 = "ac3";
const EAC3 = "eac3";
const DTS = "dts";
const TRUEHD = "truehd";
const OPUS = "opus";
const VORBIS = "vorbis";
const FLAC = "flac";

const MP4 = "mp4";
const M4V = "m4v";
const MOV = "mov";
const MKV = "mkv";
const WEBM = "webm";
const TS = "ts";
const MPEGTS = "mpegts";
const AVI = "avi";

const BASELINE = "baseline";
const CONSTRAINED_BASELINE = "constrained baseline";
const MAIN = "main";
const HIGH = "high";
const MAIN_10 = "main 10";
const HIGH_10 = "high 10";

const VIDEO: ReadonlySet<string> = new Set([
  H264,
  HEVC,
  VP9,
  AV1,
  MPEG2,
  MPEG4,
  VC1,
]);

const AUDIO: ReadonlySet<string> = new Set([
  AAC,
  MP3,
  AC3,
  EAC3,
  DTS,
  TRUEHD,
  OPUS,
  VORBIS,
  FLAC,
]);

/** What an HDMI sink can be handed as it is. */
const PASSTHROUGH_AUDIO: ReadonlySet<string> = new Set([
  AC3,
  EAC3,
  DTS,
  TRUEHD,
]);

const CONTAINERS: ReadonlySet<string> = new Set([
  MP4,
  M4V,
  MOV,
  MKV,
  WEBM,
  TS,
  MPEGTS,
  AVI,
]);

const H264_PROFILES: ReadonlySet<string> = new Set([
  BASELINE,
  CONSTRAINED_BASELINE,
  MAIN,
  HIGH,
  HIGH_10,
]);

const HEVC_PROFILES: ReadonlySet<string> = new Set([MAIN, MAIN_10]);

/** Subtitle formats read as text: in the stream, or as WebVTT the server converts to. */
const TEXT_SUBTITLES: ReadonlySet<string> = new Set([
  "srt",
  "subrip",
  "ass",
  "ssa",
  "vtt",
  "webvtt",
  "mov_text",
]);

/** Subtitle formats that are pictures: the server burns them into the video when one is selected. */
const IMAGE_SUBTITLES: ReadonlySet<string> = new Set([
  "pgs",
  "pgssub",
  "dvdsub",
  "dvd_subtitle",
  "vobsub",
  "dvb_subtitle",
  "dvbsub",
  "xsub",
]);

/** [name] in the vocabulary's form (trimmed, lowercase); a name we don't know passes through, only folded. */
function normalize(name: string | null): string | null {
  return name === null ? null : name.trim().toLowerCase();
}

function isTextSubtitle(codec: string | null): boolean {
  const folded = normalize(codec);
  return folded !== null && TEXT_SUBTITLES.has(folded);
}

function isImageSubtitle(codec: string | null): boolean {
  const folded = normalize(codec);
  return folded !== null && IMAGE_SUBTITLES.has(folded);
}

/**
 * Throws [ModelError] with the Kotlin `require`'s reason when a name in [names] is not in [known]. It is the Kotlin
 * `internal` helper the capability types share; it is exported because the model is split over files here.
 */
export function requireKnown(
  what: string,
  names: ReadonlySet<string>,
  known: ReadonlySet<string>,
): void {
  const unknown = [...names].filter((name) => !known.has(name)).sort();
  if (unknown.length > 0) {
    throw new ModelError(`Unknown ${what}: [${unknown.join(", ")}]`);
  }
}

/** The vocabulary, as the Kotlin `object Codecs`. */
export const Codecs = {
  H264,
  HEVC,
  VP9,
  AV1,
  MPEG2,
  MPEG4,
  VC1,

  AAC,
  MP3,
  AC3,
  EAC3,
  DTS,
  TRUEHD,
  OPUS,
  VORBIS,
  FLAC,

  MP4,
  M4V,
  MOV,
  MKV,
  WEBM,
  TS,
  MPEGTS,
  AVI,

  BASELINE,
  CONSTRAINED_BASELINE,
  MAIN,
  HIGH,
  MAIN_10,
  HIGH_10,

  VIDEO,
  AUDIO,
  PASSTHROUGH_AUDIO,
  CONTAINERS,
  H264_PROFILES,
  HEVC_PROFILES,
  TEXT_SUBTITLES,
  IMAGE_SUBTITLES,

  normalize,
  isTextSubtitle,
  isImageSubtitle,
};
