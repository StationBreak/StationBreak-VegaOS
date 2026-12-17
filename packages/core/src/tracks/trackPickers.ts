// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { Codecs } from "../model/codecs";
import type { MediaSourceId } from "../model/ids";
import { LanguageCodes } from "../model/languageCodes";
import type { MediaSource, MediaStreamInfo } from "../model/playback";
import { flagsOf } from "../model/trackFlags";
import type { SubtitleCarry } from "./trackCarry";
import {
  SEPARATOR,
  audioCodec,
  bitrate,
  flagWords,
  isEditionName,
  layout,
  resolution,
  toldApart,
  videoCodec,
} from "./trackLabels";

// THE PICKER MODEL (#88, design doc B1, B2.8 and B3 of the reference): what the Audio, Subtitles and Version chips say
// and the rows each picker lists, from what is playing. Pure: no React, no storage, no clock. The banner's UI draws it
// and calls the app's choose path with a row's `choice`; nothing here changes anything.
//
// A chip says WHAT is in use as data: the words of what plays, or a state (off, none, unknown) the UI words itself,
// so it can tell "the item has no subtitles" from "off" from "not known". The words are the Fire reference's (v1.0.0
// StreamLabels.kt, see ./trackLabels): the language (an English name from LanguageCodes, else its ISO code in capitals,
// "Unknown" for none), the flags ("Commentary", "With sound descriptions", "Foreign parts only"), the layout and codec;
// "Off"; "Server default"; "Text" and "Picture". A version's name is library text: control and direction characters are
// dropped, it is capped, and it shows only when it says more than the picture and the programme's title do. A stream's
// own title tells twin rows apart and is otherwise never shown.

/** How long a choice takes to show: `retune` pauses the picture briefly while the stream is asked for again. */
export type SwitchCost = "instant" | "retune";

type ChoiceKind = TrackPickerChoice["kind"];

// One entry per kind, so the day a kind is proven instant on a stick it is one line here, and the row's cost and the choose
// path both follow. Today every one is a re-tune: the app forces a transcode, so an audio track is a different stream, and
// a subtitle is a separate file the player adds after the load (design doc B3; the reference switches an audio track
// instantly on a direct play, which the app does not have).
const COST: Readonly<Record<ChoiceKind, SwitchCost>> = {
  audio: "retune",
  subtitle: "retune",
  subtitleOff: "retune",
  subtitleServerDefault: "retune",
  version: "retune",
};

/** What a choice costs (design doc B3), for a row's `cost`. */
function switchCost(kind: ChoiceKind): SwitchCost {
  return COST[kind];
}

/**
 * What plays now: the versions the server offered, the one playing, and its audio and subtitle. `audioIndex`,
 * `subtitle.index` and the stream indices belong to `sourceId`'s version; a `sourceId` the sources do not list is not
 * guessed at (every picker then reads unknown). `subtitle` is what the carry rules decided for this programme
 * (`TrackCarry.tracksFor`): `serverDefault` means the version's own default subtitle shows, which the picker resolves
 * itself, so the caller passes the carry result as it is.
 */
export interface PlayingTracks {
  readonly sources: readonly MediaSource[];
  readonly sourceId: MediaSourceId;
  /** The audio stream index that plays; null when the server's default does. */
  readonly audioIndex: number | null;
  readonly subtitle: SubtitleCarry;
  /** True when the server re-encodes the video (every stream the app plays today): a pass-through to `TrackPickers.transcoding`, for the UI to word. */
  readonly transcoding: boolean;
  /** The programme's and the episode's titles: a version's name that only repeats one is not shown. */
  readonly titles?: readonly string[];
}

/** What the app does when a row is chosen. */
export type TrackPickerChoice =
  | {
      readonly kind: "audio";
      readonly sourceId: MediaSourceId;
      readonly index: number;
      /** Canonical code, null when the track has no language: a preference to carry needs one. */
      readonly language: string | null;
    }
  | {
      readonly kind: "subtitle";
      /** The version the index belongs to: a stream index means nothing in another version, so the choose path can check it. */
      readonly sourceId: MediaSourceId;
      readonly index: number;
      readonly language: string | null;
      readonly hearingImpaired: boolean;
      /** True for a text track, false for a picture one (burned in by a transcode). */
      readonly text: boolean;
    }
  | { readonly kind: "subtitleOff" }
  /** The way back to the server deciding again: forgets the stored subtitle choice. */
  | { readonly kind: "subtitleServerDefault" }
  /** The version to play. It names no track: the new version's tracks come from the carried language preferences. */
  | { readonly kind: "version"; readonly sourceId: MediaSourceId };

export interface TrackPickerRow {
  /** Stable for a given row, for a list key. */
  readonly id: string;
  /** Distinct within its picker: rows that would read alike are told apart by their place among them. */
  readonly label: string;
  /** The row that plays now: choosing it does nothing. */
  readonly current: boolean;
  readonly cost: SwitchCost;
  readonly choice: TrackPickerChoice;
}

/** What a chip is showing: the words of what is in use, or a state the UI words itself. */
export type ChipValue =
  | { readonly kind: "text"; readonly text: string }
  /** Subtitles are off (the viewer's choice or nothing playing). */
  | { readonly kind: "off" }
  /** The item has nothing to choose from (no subtitle tracks). */
  | { readonly kind: "none" }
  /** What plays is not known (no audio track named and no server default, or an index the version does not have). */
  | { readonly kind: "unknown" };

export interface TrackPickerChip {
  /** Which chip this is: an identifier, the UI owns the word it shows. */
  readonly label: "Audio" | "Subtitles" | "Version";
  readonly value: ChipValue;
  /** A button with a picker over it; false when there is nothing to choose between. */
  readonly focusable: boolean;
}

export interface TrackPicker {
  readonly chip: TrackPickerChip;
  readonly rows: readonly TrackPickerRow[];
  /** The row to focus when the picker opens: the one that plays (the first when none is known). */
  readonly focusRow: number;
}

export interface TrackPickers {
  readonly audio: TrackPicker;
  readonly subtitles: TrackPicker;
  readonly version: TrackPicker;
  /** True when the server re-encodes the video: the UI puts its own word for that before the Version chip's text. */
  readonly transcoding: boolean;
}

function languageName(code: string | null): string {
  const canonical = LanguageCodes.canonical(code);
  if (canonical === null) return "Unknown";
  return LanguageCodes.name(canonical) ?? canonical.toUpperCase();
}

const join = (parts: readonly (string | null)[]): string =>
  parts.filter((part): part is string => part !== null).join(SEPARATOR);

/** "English · Commentary · 5.1 · AC3": language (or Unknown), flags, layout and codec. */
function audioLabel(stream: MediaStreamInfo): string {
  return join([
    languageName(stream.language),
    ...flagWords(flagsOf(stream)),
    layout(stream.channels),
    audioCodec(stream.codec),
  ]);
}

/** "English · With sound descriptions · Text": language (or Unknown), flags, then Text or Picture (nothing for another form). */
function subtitleLabel(stream: MediaStreamInfo): string {
  const form = Codecs.isTextSubtitle(stream.codec)
    ? "Text"
    : Codecs.isImageSubtitle(stream.codec)
      ? "Picture"
      : null;
  return join([
    languageName(stream.language),
    ...flagWords(flagsOf(stream)),
    form,
  ]);
}

/** The Audio chip's value: "English 5.1", the language and layout in use. */
function audioInUse(stream: MediaStreamInfo): string {
  return [languageName(stream.language), layout(stream.channels)]
    .filter((part) => part !== null)
    .join(" ");
}

// Control, format and direction characters: library text must not move or hide what is drawn around it.
const UNSAFE =
  /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g;

function safeName(text: string | null): string | null {
  if (text === null) return null;
  const cleaned = text.replace(UNSAFE, " ").replace(/\s+/g, " ").trim();
  // No cap: a name over 40 characters is taken for a file name and never shown (trackLabels.isEditionName).
  return cleaned.length === 0 ? null : cleaned;
}

/** What a track's own title adds to tell twins apart: library text, already cleaned and capped by the decoder. */
const titleOf = (stream: MediaStreamInfo): string | null =>
  stream.title?.trim() || null;

/** A version's picture and name: "1080p · HEVC · Director's Cut", the name only when it says something more; "Unknown" for none. */
function versionLabel(version: MediaSource, titles: readonly string[]): string {
  const video = version.streams.find((s) => s.kind === "VIDEO");
  const picture = [
    video === undefined ? null : resolution(video.width, video.height),
    video?.codec ? videoCodec(video.codec) : null,
  ];
  const name = safeName(version.name);
  const said = picture.filter((part) => part !== null);
  const edition =
    name !== null && isEditionName(name, said, titles) ? name : null;
  return join([...picture, edition]) || "Unknown";
}

function row(
  id: string,
  label: string,
  current: boolean,
  choice: TrackPickerChoice,
): TrackPickerRow {
  return { id, label, current, cost: switchCost(choice.kind), choice };
}

function picker(
  chip: TrackPickerChip,
  rows: readonly TrackPickerRow[],
): TrackPicker {
  const focus = rows.findIndex((r) => r.current);
  return { chip, rows, focusRow: focus < 0 ? 0 : focus };
}

const text = (value: string): ChipValue => ({ kind: "text", text: value });
const UNKNOWN: ChipValue = { kind: "unknown" };

function audioPicker(source: MediaSource, playing: PlayingTracks): TrackPicker {
  const tracks = source.streams.filter((s) => s.kind === "AUDIO");
  // What plays when the app named no track is the server's default; with neither, nothing is known and no row is current.
  const wanted = playing.audioIndex ?? source.defaultAudioIndex;
  const current = tracks.find((s) => s.index === wanted)?.index ?? null;
  const labels = toldApart(tracks.map(audioLabel), tracks.map(titleOf));
  const rows = tracks.map((stream, position) =>
    row(`audio:${stream.index}`, labels[position], stream.index === current, {
      kind: "audio",
      sourceId: source.id,
      index: stream.index,
      language: LanguageCodes.canonical(stream.language),
    }),
  );
  const playingTrack = tracks.find((s) => s.index === current);
  // No audio stream at all is its own state: not "unknown", which is a track the model cannot name.
  const value: ChipValue =
    tracks.length === 0
      ? { kind: "none" }
      : playingTrack === undefined
        ? UNKNOWN
        : text(audioInUse(playingTrack));
  return picker({ label: "Audio", value, focusable: rows.length > 1 }, rows);
}

function subtitlePicker(
  source: MediaSource,
  playing: PlayingTracks,
): TrackPicker {
  const tracks = source.streams.filter((s) => s.kind === "SUBTITLE");
  if (tracks.length === 0) {
    return picker(
      { label: "Subtitles", value: { kind: "none" }, focusable: false },
      [],
    );
  }
  // What shows: the carried track, or the version's own default when the server decides; nothing for off.
  const wanted =
    playing.subtitle.kind === "track"
      ? playing.subtitle.index
      : playing.subtitle.kind === "serverDefault"
        ? source.defaultSubtitleIndex
        : null;
  const shown = tracks.find((s) => s.index === wanted);
  // A carried track index the version does not have is not "Off": what shows is not known.
  const stale = playing.subtitle.kind === "track" && shown === undefined;
  const labels = toldApart(tracks.map(subtitleLabel), tracks.map(titleOf));
  const rows: TrackPickerRow[] = [
    row("subtitle:off", "Off", !stale && shown === undefined, {
      kind: "subtitleOff",
    }),
    ...tracks.map((stream, position) =>
      row(`subtitle:${stream.index}`, labels[position], stream === shown, {
        kind: "subtitle",
        sourceId: source.id,
        index: stream.index,
        language: LanguageCodes.canonical(stream.language),
        hearingImpaired: flagsOf(stream).sdh,
        text: Codecs.isTextSubtitle(stream.codec),
      }),
    ),
    // An action, never current: the chip and the focus show the track it resolves to (or Off), so the UI adds no mark here.
    row("subtitle:default", "Server default", false, {
      kind: "subtitleServerDefault",
    }),
  ];
  // The chip says the language in use, not the whole row.
  const value: ChipValue = stale
    ? UNKNOWN
    : shown === undefined
      ? { kind: "off" }
      : text(languageName(shown.language));
  return picker({ label: "Subtitles", value, focusable: true }, rows);
}

function versionPicker(
  playing: PlayingTracks,
  source: MediaSource,
): TrackPicker {
  const labels = toldApart(
    playing.sources.map((version) =>
      versionLabel(version, playing.titles ?? []),
    ),
    playing.sources.map((version) => bitrate(version.bitrate)),
  );
  const rows = playing.sources.map((version, position) =>
    row(
      `version:${version.id.value}`,
      labels[position],
      version.id.value === source.id.value,
      { kind: "version", sourceId: version.id },
    ),
  );
  const playingRow = rows.find((r) => r.current);
  return picker(
    {
      label: "Version",
      value: playingRow === undefined ? UNKNOWN : text(playingRow.label),
      focusable: playing.sources.length > 1,
    },
    rows,
  );
}

/** The three chips and pickers for what plays now. Pure: the same stream gives the same answer. */
export function trackPickers(playing: PlayingTracks): TrackPickers {
  const source = playing.sources.find(
    (s) => s.id.value === playing.sourceId.value,
  );
  const transcoding = playing.transcoding;
  if (source === undefined) {
    const unknown = (label: TrackPickerChip["label"]): TrackPicker =>
      picker({ label, value: UNKNOWN, focusable: false }, []);
    return {
      audio: unknown("Audio"),
      subtitles: unknown("Subtitles"),
      version: unknown("Version"),
      transcoding,
    };
  }
  return {
    audio: audioPicker(source, playing),
    subtitles: subtitlePicker(source, playing),
    version: versionPicker(playing, source),
    transcoding,
  };
}
