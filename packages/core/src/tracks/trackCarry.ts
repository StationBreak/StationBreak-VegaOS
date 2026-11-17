// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { Codecs } from "../model/codecs";
import type { MediaSourceId } from "../model/ids";
import { LanguageCodes } from "../model/languageCodes";
import type { MediaSource, MediaStreamInfo } from "../model/playback";
import { flagsOf } from "../model/trackFlags";
import type { SubtitlePreference, TrackPreferences } from "./trackChoiceStore";

/** What the carried preferences say to do about the subtitles of one programme. */
export type SubtitleCarry =
  | { readonly kind: "serverDefault" }
  | { readonly kind: "off" }
  | { readonly kind: "track"; readonly index: number };

/** Nothing carries: the server's default applies, silently. */
export const SUBTITLE_SERVER_DEFAULT: SubtitleCarry = { kind: "serverDefault" };

/** The viewer's choice is off: no subtitles, whatever the server's default. */
export const SUBTITLE_OFF: SubtitleCarry = { kind: "off" };

/** Show this text subtitle track (the server's stream [index]). */
export function subtitleTrack(index: number): SubtitleCarry {
  return { kind: "track", index };
}

/**
 * What carries onto one programme: an audio track ([audioIndex], null for the server's default) and the subtitles.
 */
export interface CarriedTracks {
  readonly audioIndex: number | null;
  readonly subtitles: SubtitleCarry;
}

/** True when nothing carries, so the tune needs no override and the server's own defaults stand. */
export function isServerDefault(carried: CarriedTracks): boolean {
  return (
    carried.audioIndex === null && carried.subtitles.kind === "serverDefault"
  );
}

/** The tracks of [source] that [preferences] choose. Pure: the same preferences and source give the same answer. */
function tracksFor(
  preferences: TrackPreferences,
  source: MediaSource,
): CarriedTracks {
  return {
    audioIndex:
      preferences.audioLanguage !== null
        ? audio(preferences.audioLanguage, source)
        : null,
    subtitles:
      preferences.subtitles !== null
        ? subtitles(preferences.subtitles, source)
        : SUBTITLE_SERVER_DEFAULT,
  };
}

/** The version remembered for the item, if the item still offers it; null leaves the server's order to choose. */
function version(
  remembered: MediaSourceId | null,
  sources: readonly MediaSource[],
): MediaSourceId | null {
  if (remembered === null) return null;
  return sources.some((source) => source.id.value === remembered.value)
    ? remembered
    : null;
}

/**
 * The audio track in [language]: the default-flagged one, else the first. Commentary, audio description and any
 * other flagged track never carries, however it is named.
 */
function audio(language: string, source: MediaSource): number | null {
  const candidates = source.streams.filter(
    (stream) => stream.kind === "AUDIO" && carries(stream, language),
  );
  const picked = pickDefaultOrFirst(candidates);
  return picked !== null ? picked.index : null;
}

/**
 * What [choice] says to do about [source]'s subtitles. Text tracks only: a picture subtitle is burned in, which turns
 * direct play into a transcode, so a preference never picks one. When the server's own default is a picture one, it
 * stands.
 */
function subtitles(
  choice: SubtitlePreference,
  source: MediaSource,
): SubtitleCarry {
  if (choice.kind === "off") {
    // Off does not remove a forced track: it carries only the foreign-language lines, and the viewer who turned
    // subtitles off still needs them. When the server's default is one, it stands.
    const serverDefault = defaultSubtitle(source);
    const forcedDefault =
      serverDefault !== null && flagsOf(serverDefault).forced;
    return forcedDefault ? SUBTITLE_SERVER_DEFAULT : SUBTITLE_OFF;
  }
  const inLanguage = source.streams
    .filter(
      (stream) =>
        stream.kind === "SUBTITLE" && Codecs.isTextSubtitle(stream.codec),
    )
    .filter((stream) => carries(stream, choice.language));
  // Each kind of viewer prefers their own track and takes the other kind in that language before none.
  const sdh = inLanguage.filter((stream) => flagsOf(stream).sdh);
  const plain = inLanguage.filter((stream) => !flagsOf(stream).sdh);
  const ordered = choice.hearingImpaired ? [sdh, plain] : [plain, sdh];
  for (const list of ordered) {
    const picked = pickDefaultOrFirst(list);
    if (picked !== null) return subtitleTrack(picked.index);
  }
  return SUBTITLE_SERVER_DEFAULT;
}

/** The source's default subtitle stream, or null when it has none. */
function defaultSubtitle(source: MediaSource): MediaStreamInfo | null {
  return (
    source.streams.find(
      (stream) =>
        stream.kind === "SUBTITLE" &&
        stream.index === source.defaultSubtitleIndex,
    ) ?? null
  );
}

/** Whether [stream] is in the [wanted] language and is not a track that never carries. */
function carries(stream: MediaStreamInfo, wanted: string): boolean {
  const sameLanguage = LanguageCodes.same(stream.language, wanted);
  return sameLanguage && !flagsOf(stream).neverCarries;
}

/** The default-flagged stream in [list], else the first; null when the list is empty. */
function pickDefaultOrFirst(
  list: readonly MediaStreamInfo[],
): MediaStreamInfo | null {
  const flagged = list.find((stream) => stream.isDefault);
  return flagged ?? list[0] ?? null;
}

/**
 * The carry-over rules (design doc B2.6). What carries is the language, applied when the next programme has a track in
 * it; no match leaves the server's default, silently (the stream line shows what plays). Commentary, forced and audio
 * description tracks never carry. A subtitle preference that says SDH picks an SDH track in the language and falls back
 * to a plain one; one that does not picks a plain track and falls back to an SDH one. Subtitles off does not remove a
 * forced track: when the source's default subtitle is forced, the server's default stands.
 */
export const TrackCarry = { tracksFor, version } as const;
