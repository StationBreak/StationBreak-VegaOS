// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { Codecs, requireKnown } from "./codecs";

/**
 * What one decoder handles for one video [codec]. `maxLevel` is the codec's bitstream level_idc (H.264 4.1 = 41; HEVC
 * as defined by HEVC), or null when unknown. `profiles` are lowercase ffmpeg profile names from [Codecs] (checked for
 * h264 and hevc).
 */
export interface VideoCodecSupport {
  readonly codec: string;
  readonly profiles: ReadonlySet<string>;
  readonly maxLevel: number | null;
  readonly maxWidth: number;
  readonly maxHeight: number;
  readonly maxBitDepth: number;
  readonly hdr: ReadonlySet<string>;
}

/** Throws [ModelError] with the Kotlin `init`'s reason when a name is outside the vocabulary. */
export function checkVideoCodecSupport(support: VideoCodecSupport): void {
  requireKnown("video codec", new Set([support.codec]), Codecs.VIDEO);
  if (support.codec === Codecs.H264) {
    requireKnown("h264 profile", support.profiles, Codecs.H264_PROFILES);
  } else if (support.codec === Codecs.HEVC) {
    requireKnown("hevc profile", support.profiles, Codecs.HEVC_PROFILES);
  }
}

/** A checked [VideoCodecSupport] from its seven parts. */
export function videoCodecSupport(
  codec: string,
  profiles: ReadonlySet<string>,
  maxLevel: number | null,
  maxWidth: number,
  maxHeight: number,
  maxBitDepth: number,
  hdr: ReadonlySet<string>,
): VideoCodecSupport {
  const support: VideoCodecSupport = {
    codec,
    profiles,
    maxLevel,
    maxWidth,
    maxHeight,
    maxBitDepth,
    hdr,
  };
  checkVideoCodecSupport(support);
  return support;
}

/** What the app assumes a device can stream when the probe doesn't say. */
export const DEFAULT_MAX_STREAMING_BITRATE = 40_000_000;

/**
 * What this device can play, as the player's capability probe found it: the input to the server's device profile.
 * `containers` are what the player opens directly (mp4, m4v, mkv, webm, ts ...; never avi, whose direct play fails on
 * the target TVs, spec 15). `audioPassthrough` is a subset of [Codecs.PASSTHROUGH_AUDIO]. Every name is from the
 * [Codecs] vocabulary, or construction fails.
 */
export interface DeviceCapabilities {
  readonly containers: ReadonlySet<string>;
  readonly videoCodecs: readonly VideoCodecSupport[];
  readonly audioDecoders: ReadonlySet<string>;
  readonly audioPassthrough: ReadonlySet<string>;
  readonly maxAudioChannels: number;
  readonly maxStreamingBitrate: number;
}

/** Throws [ModelError] with the Kotlin `init`'s reason when a name is outside the vocabulary. */
export function checkDeviceCapabilities(caps: DeviceCapabilities): void {
  requireKnown("container", caps.containers, Codecs.CONTAINERS);
  requireKnown("audio decoder", caps.audioDecoders, Codecs.AUDIO);
  requireKnown(
    "passthrough codec",
    caps.audioPassthrough,
    Codecs.PASSTHROUGH_AUDIO,
  );
}

/** A checked [DeviceCapabilities] from its six parts; the bitrate defaults as the Kotlin constructor's does. */
export function deviceCapabilities(
  containers: ReadonlySet<string>,
  videoCodecs: readonly VideoCodecSupport[],
  audioDecoders: ReadonlySet<string>,
  audioPassthrough: ReadonlySet<string>,
  maxAudioChannels: number,
  maxStreamingBitrate: number = DEFAULT_MAX_STREAMING_BITRATE,
): DeviceCapabilities {
  const caps: DeviceCapabilities = {
    containers,
    videoCodecs,
    audioDecoders,
    audioPassthrough,
    maxAudioChannels,
    maxStreamingBitrate,
  };
  checkDeviceCapabilities(caps);
  return caps;
}
