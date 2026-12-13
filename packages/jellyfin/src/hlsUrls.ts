// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  checkServerAddress,
  Codecs,
  serverAddressBaseUrl,
  type DeviceCapabilities,
  type ItemId,
  type MediaSource,
  type MediaSourceId,
  type MediaStreamInfo,
  type PlaySessionId,
  type ServerAddress,
  type StreamUrls,
} from "@stationbreak/core";

/**
 * What the audio takes of the budget, so the video is asked for the rest: the 192 kb/s the server itself reserves for
 * stereo AAC (`AudioBitrate=192000` in its own transcoding URL). It is also sent as `AudioBitrate`. It assumes stereo
 * AAC: with more channels the server's own audio bitrate would be higher.
 */
const AUDIO_RESERVE = 192_000;

/** An ID that is a dot segment would climb out of the path, however it is encoded; no real ID is one. */
const DOT_SEGMENTS: ReadonlySet<string> = new Set([".", ".."]);

/** An ID used as a path segment, refusing the two that would climb out of the path. The message names no ID. */
function segment(id: string): string {
  if (DOT_SEGMENTS.has(id))
    throw new RangeError("An ID can't be a dot segment");
  return id;
}

/**
 * A URL under construction: a base address that already ends without a slash, encoded path segments joined with `/`,
 * and `name=value` query parameters joined with `&` after a `?`. Every side of every pair is percent-encoded. No
 * credential is ever added.
 */
class UrlBuilder {
  private readonly base: string;

  private readonly segments: string[] = [];

  private readonly parameters: string[] = [];

  constructor(base: string) {
    this.base = base;
  }

  pathSegment(value: string): void {
    this.segments.push(encodeURIComponent(value));
  }

  param(name: string, value: string | number | boolean): void {
    this.parameters.push(
      `${encodeURIComponent(name)}=${encodeURIComponent(String(value))}`,
    );
  }

  build(): string {
    const path = this.segments.join("/");
    const query =
      this.parameters.length === 0 ? "" : `?${this.parameters.join("&")}`;
    return `${this.base}/${path}${query}`;
  }
}

/** What the server may put in the transcoded audio: AAC, or a codec the sink takes as it is. */
export function transcodeAudio(caps: DeviceCapabilities): string {
  const passthrough = Array.from(caps.audioPassthrough).sort();
  return [Codecs.AAC, ...passthrough].join(",");
}

/**
 * The profile names to send for `support`. ffprobe names an encoder's baseline-without-extras output "Constrained
 * Baseline" (x264's ultrafast does, and so do most phones), which the server compares as a name of its own, so it has
 * to be listed beside "baseline". Every baseline decoder plays it: it is the subset of baseline. They are in the set's own
 * order, as the Kotlin sends them, with their spaces (the device profile keeps them; the HLS URL strips them).
 */
export function profileNames(
  support: DeviceCapabilities["videoCodecs"][number],
): readonly string[] {
  const names: string[] = [];
  for (const name of support.profiles) {
    if (support.codec === Codecs.H264 && name === Codecs.BASELINE) {
      names.push(name, Codecs.CONSTRAINED_BASELINE);
    } else {
      names.push(name);
    }
  }
  return names;
}

/**
 * Stream request options beyond the reference's own URL. Off by default, so a default URL is exactly the one the
 * reference sends (`SegmentContainer=ts`).
 */
export interface HlsOptions {
  /**
   * Asks for fragmented MP4 segments (`SegmentContainer=mp4`) instead of MPEG-TS. EVIDENCE: measured against a Jellyfin
   * 12.4 server with forced transcode: the master and media playlists come back as asked (VOD, `#EXT-X-VERSION:7`, an
   * `#EXT-X-MAP` init segment, `hls1/main/<n>.mp4` segments of 3 s, all URIs relative). Fragmented MP4 is the container
   * measured to play through the Vega media source (the player spike on the virtual device: commit 9c821d3, note
   * docs/spikes/vega-player.md on the unmerged branch issue-9-player-spike). MPEG-TS segments in MSE were not measured
   * there; Amazon says the platform accepts them, so this is the measured choice, not the only one. Other server
   * versions are not measured.
   * Audio is always asked for. A source with no audio stream gives a video-only transcode whatever audio parameters are
   * sent (measured: init segment with one H.264 track), so no special request shape is needed. The master's CODECS line
   * is wrong (`avc1.424029` for High 4.1 video): read the codec from the init segment's avcC instead.
   */
  readonly fragmentedMp4?: boolean;
}

/**
 * Stream URLs made from the base address, IDs and the device's own limits, and nothing else: never the server's
 * `TranscodingUrl`, `DeliveryUrl` or file path, and no credential in the query or userinfo. `playSession` is a hint for
 * the server, not a secret. The `Authorization` header is added by the media client, which also tells the server the
 * device.
 */
export class HlsUrls implements StreamUrls {
  private readonly address: ServerAddress;

  private readonly item: ItemId;

  private readonly playSession: PlaySessionId | null;

  constructor(
    address: ServerAddress,
    item: ItemId,
    playSession: PlaySessionId | null,
  ) {
    // A record that skipped `serverAddress()` must not reach the URL's authority.
    checkServerAddress(address);
    this.address = address;
    this.item = item;
    this.playSession = playSession;
  }

  original(source: MediaSourceId): string {
    const url = this.base();
    url.pathSegment("Videos");
    url.pathSegment(segment(this.item.value));
    url.pathSegment("stream");
    url.param("static", "true");
    url.param("mediaSourceId", segment(source.value));
    if (this.playSession !== null) {
      url.param("playSessionId", this.playSession.value);
    }
    return url.build();
  }

  hls(
    source: MediaSource,
    audioIndex: number | null,
    burnIn: number | null,
    limits: DeviceCapabilities,
    forceTranscode: boolean,
    options: HlsOptions = {},
  ): string {
    const h264 = limits.videoCodecs.find(
      (codec) => codec.codec === Codecs.H264,
    );
    const maxBitrate = limits.maxStreamingBitrate;
    // The server resolved the user's own track preference into the source's default; without this the server would
    // fall back to the file's first track.
    const audio = audioIndex ?? source.defaultAudioIndex;
    const url = this.base();
    url.pathSegment("Videos");
    url.pathSegment(segment(this.item.value));
    url.pathSegment("master.m3u8");
    url.param("MediaSourceId", segment(source.id.value));
    if (this.playSession !== null) {
      url.param("PlaySessionId", this.playSession.value);
    }
    url.param("VideoCodec", Codecs.H264);
    url.param("AudioCodec", transcodeAudio(limits));
    url.param("MaxAudioChannels", limits.maxAudioChannels);
    url.param("TranscodingMaxAudioChannels", limits.maxAudioChannels);
    if (h264 !== undefined) {
      url.param("MaxWidth", h264.maxWidth);
      url.param("MaxHeight", h264.maxHeight);
      if (h264.maxLevel !== null) url.param("h264-level", h264.maxLevel);
      if (h264.profiles.size > 0) {
        // The server's own spelling in this URL has no space ("constrainedbaseline"); the profile body keeps it.
        url.param(
          "h264-profile",
          profileNames(h264)
            .map((name) => name.replace(/ /g, ""))
            .join(","),
        );
      }
      url.param("h264-videobitdepth", h264.maxBitDepth);
    }
    url.param("MaxStreamingBitrate", maxBitrate);
    url.param("VideoBitrate", Math.max(maxBitrate - AUDIO_RESERVE, 1));
    url.param("AudioBitrate", AUDIO_RESERVE);
    url.param(
      "SegmentContainer",
      options.fragmentedMp4 === true ? Codecs.MP4 : Codecs.TS,
    );
    // A copy cut at a non-keyframe leaves holes in the media source's buffer (the player decodes only from a keyframe), so fMP4
    // segments are cut on keyframes; MPEG-TS stays as the reference sends it.
    url.param(
      "BreakOnNonKeyFrames",
      options.fragmentedMp4 === true ? "False" : "True",
    );
    url.param("AllowVideoStreamCopy", !forceTranscode);
    url.param("AllowAudioStreamCopy", options.fragmentedMp4 !== true);
    if (audio !== null) url.param("AudioStreamIndex", audio);
    if (burnIn !== null) {
      url.param("SubtitleStreamIndex", burnIn);
      url.param("SubtitleMethod", "Encode");
    }
    return url.build();
  }

  subtitle(source: MediaSourceId, stream: MediaStreamInfo): string | null {
    const text =
      stream.kind === "SUBTITLE" &&
      stream.codec !== null &&
      Codecs.isTextSubtitle(stream.codec);
    // A dot segment would climb out of the path; no real source ID is one.
    if (
      !text ||
      stream.delivery !== "SEPARATE" ||
      DOT_SEGMENTS.has(source.value)
    ) {
      return null;
    }
    const url = this.base();
    url.pathSegment("Videos");
    url.pathSegment(segment(this.item.value));
    url.pathSegment(source.value);
    url.pathSegment("Subtitles");
    url.pathSegment(String(stream.index));
    url.pathSegment("0");
    url.pathSegment("Stream.vtt");
    return url.build();
  }

  private base(): UrlBuilder {
    return new UrlBuilder(serverAddressBaseUrl(this.address));
  }
}
