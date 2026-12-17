// Synthetic streams for the chips and the picker's tests: languages are codes, titles are made-up words. Test support only.
import {
  mediaSource,
  mediaSourceId,
  mediaStreamInfo,
  type MediaStreamInfo,
  type PlayingTracks,
} from "@stationbreak/core";

const video = (index: number) =>
  mediaStreamInfo(
    index,
    "VIDEO",
    "hevc",
    null,
    null,
    1920,
    1080,
    false,
    true,
    false,
    null,
  );

const audio = (
  index: number,
  language: string,
  channels: number,
  codec: string,
  isDefault = false,
) =>
  mediaStreamInfo(
    index,
    "AUDIO",
    codec,
    language,
    channels,
    null,
    null,
    false,
    isDefault,
    false,
    null,
  );

const subtitle = (index: number, language: string) =>
  mediaStreamInfo(
    index,
    "SUBTITLE",
    "subrip",
    language,
    null,
    null,
    null,
    true,
    false,
    false,
    "SEPARATE",
  );

const version = (id: string, streams: MediaStreamInfo[]) =>
  mediaSource(
    mediaSourceId(id),
    null,
    "mkv",
    null,
    false,
    false,
    true,
    streams,
    null,
    null,
  );

/** One version: two audio tracks (English 5.1 plays) and two subtitle tracks, subtitles off. */
export const MOVIE = version("src00001", [
  video(0),
  audio(1, "eng", 6, "ac3", true),
  audio(2, "spa", 2, "aac"),
  subtitle(3, "eng"),
  subtitle(4, "spa"),
]);

/** One version, one audio track, no subtitle tracks: nothing to choose between. */
export const PLAIN = version("src00002", [
  video(0),
  audio(1, "eng", 2, "aac", true),
]);

export const playing = (over: Partial<PlayingTracks> = {}): PlayingTracks => ({
  sources: [MOVIE],
  sourceId: MOVIE.id,
  audioIndex: 1,
  subtitle: { kind: "off" },
  transcoding: true,
  ...over,
});

export const playingPlain = (): PlayingTracks =>
  playing({ sources: [PLAIN], sourceId: PLAIN.id, audioIndex: 1 });
