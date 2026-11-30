// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { DeviceCapabilities } from "./deviceCapabilities";
import type { ItemId, MediaSourceId, PlaySessionId } from "./ids";
import { ModelError } from "./types";

/** Which kind of track a [MediaStreamInfo] is. */
export const STREAM_KINDS = ["VIDEO", "AUDIO", "SUBTITLE"] as const;

export type StreamKind = (typeof STREAM_KINDS)[number];

/** How the server would deliver a subtitle. Taken from the server's delivery method, never from a URL it supplied. */
export const SUBTITLE_DELIVERIES = [
  "IN_STREAM",
  "SEPARATE",
  "BURNED_IN",
  "NONE",
] as const;

export type SubtitleDelivery = (typeof SUBTITLE_DELIVERIES)[number];

/** How the server is delivering the stream, as the dashboard shows it. */
export const PLAY_METHODS = [
  "DirectPlay",
  "DirectStream",
  "Transcode",
] as const;

export type PlayMethod = (typeof PLAY_METHODS)[number];

/**
 * One track of a [MediaSource]. `index` is the server's own stream index, the number to send back when choosing a
 * track. `delivery` is set for subtitle streams only. `positionInKind` is the stream's 0-based position among the
 * file's embedded streams of its own `kind` (the third audio track is 2), or null for an external subtitle, which is
 * not in the file. A player that numbers tracks per kind (Media3's track groups on direct play) maps `index` to its
 * own track with it. `videoProfile` (a [Codecs] profile name), `videoLevel` (level_idc) and `bitDepth` describe a video
 * stream and are null when the server did not say; the route oracle skips a limit it has no fact for.
 */
export interface MediaStreamInfo {
  readonly index: number;
  readonly kind: StreamKind;
  readonly codec: string | null;
  readonly language: string | null;
  readonly channels: number | null;
  readonly width: number | null;
  readonly height: number | null;
  readonly isExternal: boolean;
  readonly isDefault: boolean;
  readonly isForced: boolean;
  readonly delivery: SubtitleDelivery | null;
  readonly positionInKind: number | null;
  readonly videoProfile: string | null;
  readonly videoLevel: number | null;
  readonly bitDepth: number | null;
  /**
   * The file's own name for the track, when it has one (library text: shown, never logged). Already cleaned and capped
   * when it gets here: a producer of streams (the Jellyfin decoder's `trackTitle`) must not hand over raw server text.
   */
  readonly title: string | null;
  /** The server's generated label ("English - AC3 - 5.1"); read for flags only, never shown as the row's name. */
  readonly displayTitle: string | null;
  /** The server's own flag for subtitles for the deaf and hard of hearing. */
  readonly isHearingImpaired: boolean;
  /**
   * A video track's `IsInterlaced`: true or false when the server said so, null when it did not (or it is not a video track): unknown,
   * never taken as interlaced.
   */
  readonly isInterlaced: boolean | null;
}

/** A [MediaStreamInfo] from its parts; the last seven default as the Kotlin constructor's do. */
export function mediaStreamInfo(
  index: number,
  kind: StreamKind,
  codec: string | null,
  language: string | null,
  channels: number | null,
  width: number | null,
  height: number | null,
  isExternal: boolean,
  isDefault: boolean,
  isForced: boolean,
  delivery: SubtitleDelivery | null,
  positionInKind: number | null = null,
  videoProfile: string | null = null,
  videoLevel: number | null = null,
  bitDepth: number | null = null,
  title: string | null = null,
  displayTitle: string | null = null,
  isHearingImpaired = false,
  isInterlaced: boolean | null = null,
): MediaStreamInfo {
  return {
    index,
    kind,
    codec,
    language,
    channels,
    width,
    height,
    isExternal,
    isDefault,
    isForced,
    delivery,
    positionInKind,
    videoProfile,
    videoLevel,
    bitDepth,
    title,
    displayTitle,
    isHearingImpaired,
    isInterlaced,
  };
}

/**
 * One playable version of an item. The server's file path is deliberately not here (R2). `runtime` is in whole
 * milliseconds, as the rest of the model measures a duration.
 */
export interface MediaSource {
  readonly id: MediaSourceId;
  readonly name: string | null;
  readonly container: string | null;
  readonly runtime: bigint | null;
  readonly supportsDirectPlay: boolean;
  readonly supportsDirectStream: boolean;
  readonly supportsTranscoding: boolean;
  readonly streams: readonly MediaStreamInfo[];
  readonly defaultAudioIndex: number | null;
  readonly defaultSubtitleIndex: number | null;
  readonly bitrate: number | null;
  readonly transcodeReasons: ReadonlySet<string>;
}

/** A [MediaSource] from its parts; everything after `supportsDirectStream` defaults as the Kotlin constructor's does. */
export function mediaSource(
  id: MediaSourceId,
  name: string | null,
  container: string | null,
  runtime: bigint | null,
  supportsDirectPlay: boolean,
  supportsDirectStream: boolean,
  supportsTranscoding = false,
  streams: readonly MediaStreamInfo[] = [],
  defaultAudioIndex: number | null = null,
  defaultSubtitleIndex: number | null = null,
  bitrate: number | null = null,
  transcodeReasons: ReadonlySet<string> = new Set<string>(),
): MediaSource {
  return {
    id,
    name,
    container,
    runtime,
    supportsDirectPlay,
    supportsDirectStream,
    supportsTranscoding,
    streams,
    defaultAudioIndex,
    defaultSubtitleIndex,
    bitrate,
    transcodeReasons,
  };
}

/**
 * How a player wants to start: the device `capabilities`, where to `start` (milliseconds from the item's beginning),
 * and which tracks. A null `audioIndex` or `subtitleIndex` lets the server apply the user's preferences.
 * `forceTranscode` asks for a transcode even where the file could be played as stored.
 */
export interface PlaybackRequest {
  readonly capabilities: DeviceCapabilities;
  readonly start: bigint;
  readonly audioIndex: number | null;
  readonly subtitleIndex: number | null;
  readonly forceTranscode: boolean;
}

/** Throws [ModelError] with the Kotlin `init`'s reason when the start is negative. */
export function checkPlaybackRequest(request: PlaybackRequest): void {
  if (request.start < 0n) throw new ModelError("start must not be negative");
}

/** A checked [PlaybackRequest] from its five parts. */
export function playbackRequest(
  capabilities: DeviceCapabilities,
  start: bigint,
  audioIndex: number | null,
  subtitleIndex: number | null,
  forceTranscode: boolean,
): PlaybackRequest {
  const request: PlaybackRequest = {
    capabilities,
    start,
    audioIndex,
    subtitleIndex,
    forceTranscode,
  };
  checkPlaybackRequest(request);
  return request;
}

/**
 * Builds URLs a player can fetch. Every URL is made from IDs and the server's base address and carries no credential:
 * not in the query, not as userinfo (R2). Authentication travels in the `Authorization` header of the shared HTTP
 * client, which the app hands to the player as `mediaCallFactory` (ADR-0016). The URLs the server's playlists in turn
 * contain may carry an `api_key`; that factory strips it.
 */
export interface StreamUrls {
  /** The server's original file for `source`, as stored (Jellyfin "direct play"). */
  original(source: MediaSourceId): string;

  /**
   * The `master.m3u8` for `source`; the server may copy streams where it agrees. The tracks are the choice the
   * server resolved, not the player's wish: `audioIndex` is the audio stream to carry, and when null it is the
   * source's own `defaultAudioIndex`, which is where the user's Jellyfin preference ended up. `burnIn` is the index
   * of a subtitle stream to burn into the picture, or null. A text subtitle never travels in this URL, embedded or
   * not: the caller fetches it as WebVTT from `subtitle`, treating an embedded one as `SEPARATE` on an HLS route (the
   * server extracts it; ADR-0016, update 2026-10-22). `limits` are the device's, `forceTranscode` stops the video
   * being copied. There is no start: the playlist covers the whole runtime from 0 and the player seeks (the server
   * rejects `StartTimeTicks` on segment requests, Jellyfin 12.2; ADR-0016).
   *
   * Each parameter is one independent fact the URL carries; a holder would only rename them (the Kotlin suppresses
   * the same long parameter list).
   */
  hls(
    source: MediaSource,
    audioIndex: number | null,
    burnIn: number | null,
    limits: DeviceCapabilities,
    forceTranscode: boolean,
  ): string;

  /** WebVTT for a text `stream` whose delivery is `SEPARATE`, else null. Made from IDs, no token. */
  subtitle(source: MediaSourceId, stream: MediaStreamInfo): string | null;
}

/**
 * What a player needs to start `itemId`: its `sources`, the `playSessionId` to report under, and the `streams` to
 * build URLs from. Nothing the server supplied as a URL or a path is kept. `toString` shows no URL.
 */
export class PlaybackInfo {
  readonly itemId: ItemId;
  readonly playSessionId: PlaySessionId | null;
  readonly sources: readonly MediaSource[];
  readonly streams: StreamUrls;

  constructor(
    itemId: ItemId,
    playSessionId: PlaySessionId | null,
    sources: readonly MediaSource[],
    streams: StreamUrls,
  ) {
    this.itemId = itemId;
    this.playSessionId = playSessionId;
    this.sources = sources;
    this.streams = streams;
  }

  toString(): string {
    return `PlaybackInfo(item=${this.itemId.value}, sources=${this.sources.length}, streams=<urls not shown>)`;
  }
}

/** A [PlaybackInfo] from its four parts (the Kotlin constructor, which has no `require`). */
export function playbackInfo(
  itemId: ItemId,
  playSessionId: PlaySessionId | null,
  sources: readonly MediaSource[],
  streams: StreamUrls,
): PlaybackInfo {
  return new PlaybackInfo(itemId, playSessionId, sources, streams);
}

/**
 * One playback progress report. `position` is how far in the player is, in milliseconds; the adapter turns it into
 * the server's units. What to report and when (the safe position, check-ins every 30 s by default, a failed stop) is
 * ADR-0018's decision.
 */
export interface PlaybackReport {
  readonly itemId: ItemId;
  readonly sourceId: MediaSourceId;
  readonly playSessionId: PlaySessionId | null;
  readonly position: bigint;
  readonly isPaused: boolean;
  readonly playMethod: PlayMethod | null;
  readonly canSeek: boolean;
}

/** A [PlaybackReport] from its parts; the last three default as the Kotlin constructor's do. */
export function playbackReport(
  itemId: ItemId,
  sourceId: MediaSourceId,
  playSessionId: PlaySessionId | null,
  position: bigint,
  isPaused = false,
  playMethod: PlayMethod | null = null,
  canSeek = true,
): PlaybackReport {
  return {
    itemId,
    sourceId,
    playSessionId,
    position,
    isPaused,
    playMethod,
    canSeek,
  };
}

/** What the server holds for the user on one item: the resume `position` and whether it counts as `played`. */
export interface UserItemState {
  readonly position: bigint;
  readonly played: boolean;
}

/** A [UserItemState] from its two parts (the Kotlin constructor, which has no `require`). */
export function userItemState(
  position: bigint,
  played: boolean,
): UserItemState {
  return { position, played };
}
