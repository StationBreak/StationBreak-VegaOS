// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { Codecs } from "../model/codecs";
import type { MediaSourceId } from "../model/ids";
import { LanguageCodes } from "../model/languageCodes";
import type { MediaSource, MediaStreamInfo } from "../model/playback";
import { flagsOf } from "../model/trackFlags";

// THE PICKER MODEL (#88, design doc B1, B2.8 and B3 of the reference): what the Audio, Subtitles and Version chips say
// and the rows each picker lists, from what is playing. Pure: no React, no storage, no clock. The banner's UI draws it
// and calls the app's choose path with a row's `choice`; nothing here changes anything.
//
// Privacy: a row's text is made of fixed words, the language (a name from a table, else its ISO code) and, for a version,
// the source's name, which is library text: control and direction characters are dropped and it is capped. A stream's own
// title and display title are read for flags (Commentary, SDH, Forced, Audio description) and never shown.

/** How long a choice takes to show: `retune` pauses the picture briefly while the stream is asked for again. */
export type SwitchCost = "instant" | "retune";

/** The kinds of choice a picker row makes. */
export type ChoiceKind =
  "audio" | "subtitle" | "subtitleOff" | "subtitleServerDefault" | "version";

/**
 * What a choice costs (design doc B3). On Vega every one is a re-tune: the app forces a transcode, so an audio track is
 * a different stream, and a subtitle is a separate file the player adds after the load. The one function both the row's
 * label and the choose path read, so they cannot disagree.
 */
export function switchCost(kind: ChoiceKind): SwitchCost {
  return COST[kind];
}

// One entry per kind, so the day a kind is proven instant on a stick it is one line here, and the row label and the choose
// path both follow.
const COST: Readonly<Record<ChoiceKind, SwitchCost>> = {
  audio: "retune",
  subtitle: "retune",
  subtitleOff: "retune",
  subtitleServerDefault: "retune",
  version: "retune",
};

/** The subtitle that shows now: nothing, or the track with this stream index. */
export type SubtitleShown =
  { readonly kind: "off" } | { readonly kind: "track"; readonly index: number };

/** What plays now: the versions the server offered, the one playing, its audio and subtitle, and the route. */
export interface PlayingStream {
  readonly sources: readonly MediaSource[];
  readonly sourceId: MediaSourceId;
  /** The audio stream index that plays; null when the server's default does. */
  readonly audioIndex: number | null;
  readonly subtitle: SubtitleShown;
  /** True when the server re-encodes the video (every stream the app plays today). */
  readonly transcoding: boolean;
}

/** What the app does when a row is chosen. */
export type PickerChoice =
  | {
      readonly kind: "audio";
      readonly sourceId: MediaSourceId;
      readonly index: number;
      /** Canonical code, null when the track has no language: a preference to carry needs one. */
      readonly language: string | null;
    }
  | {
      readonly kind: "subtitle";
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

export interface PickerRow {
  /** Stable for a given row, for a list key. */
  readonly id: string;
  readonly label: string;
  /** The row that plays now: choosing it does nothing. */
  readonly current: boolean;
  readonly cost: SwitchCost;
  readonly choice: PickerChoice;
}

export interface PickerChip {
  readonly label: "Audio" | "Subtitles" | "Version";
  /** What is in use: the audio, the subtitle ("Off", or "None" when the item has none), the picture. */
  readonly value: string;
  /** A button with a picker over it; false when there is nothing to choose between. */
  readonly focusable: boolean;
}

export interface Picker {
  readonly chip: PickerChip;
  readonly rows: readonly PickerRow[];
  /** The row to focus when the picker opens: the one that plays. */
  readonly focusRow: number;
  /** True when every row needs a re-tune: the picker then says so once, over the rows, not on each. */
  readonly allRetune: boolean;
}

export interface TrackPickers {
  readonly audio: Picker;
  readonly subtitles: Picker;
  readonly version: Picker;
}

/** The longest edition name shown in a version row. */
export const MAX_ROW_TEXT = 48;

const SEPARATOR = " · ";

// The languages `LanguageCodes` folds, by their two-letter code. Any other code is shown as itself, in capitals.
const LANGUAGE_NAMES: ReadonlyMap<string, string> = new Map([
  ["ar", "Arabic"],
  ["bg", "Bulgarian"],
  ["ca", "Catalan"],
  ["cs", "Czech"],
  ["da", "Danish"],
  ["de", "German"],
  ["el", "Greek"],
  ["en", "English"],
  ["es", "Spanish"],
  ["et", "Estonian"],
  ["fa", "Persian"],
  ["fi", "Finnish"],
  ["fr", "French"],
  ["he", "Hebrew"],
  ["hi", "Hindi"],
  ["hr", "Croatian"],
  ["hu", "Hungarian"],
  ["id", "Indonesian"],
  ["is", "Icelandic"],
  ["it", "Italian"],
  ["ja", "Japanese"],
  ["ko", "Korean"],
  ["lt", "Lithuanian"],
  ["lv", "Latvian"],
  ["nl", "Dutch"],
  ["no", "Norwegian"],
  ["pl", "Polish"],
  ["pt", "Portuguese"],
  ["ro", "Romanian"],
  ["ru", "Russian"],
  ["sk", "Slovak"],
  ["sl", "Slovenian"],
  ["sr", "Serbian"],
  ["sv", "Swedish"],
  ["th", "Thai"],
  ["tr", "Turkish"],
  ["uk", "Ukrainian"],
  ["vi", "Vietnamese"],
  ["zh", "Chinese"],
]);

function languageName(code: string | null): string {
  const canonical = LanguageCodes.canonical(code);
  if (canonical === null) return "Unknown";
  return LANGUAGE_NAMES.get(canonical) ?? canonical.toUpperCase();
}

function layoutWord(channels: number | null): string | null {
  if (channels === null || channels < 1) return null;
  if (channels === 1) return "Mono";
  if (channels === 2) return "Stereo";
  if (channels === 6) return "5.1";
  if (channels === 8) return "7.1";
  return `${channels} ch`;
}

function codecWord(codec: string | null): string | null {
  return codec === null || codec.length === 0 ? null : codec.toUpperCase();
}

const join = (parts: readonly (string | null)[]): string =>
  parts.filter((part): part is string => part !== null).join(SEPARATOR);

function audioLabel(stream: MediaStreamInfo): string {
  const flags = flagsOf(stream);
  return join([
    languageName(stream.language),
    flags.commentary ? "Commentary" : null,
    flags.description ? "Audio description" : null,
    layoutWord(stream.channels),
    codecWord(stream.codec),
  ]);
}

/** The subtitle's language and flags, as the chip says it. */
function subtitleName(stream: MediaStreamInfo): string {
  const flags = flagsOf(stream);
  return join([
    languageName(stream.language),
    flags.sdh ? "SDH" : null,
    flags.forced ? "Forced" : null,
    flags.commentary ? "Commentary" : null,
  ]);
}

function subtitleLabel(stream: MediaStreamInfo): string {
  const kind = Codecs.isTextSubtitle(stream.codec) ? "Text" : "Picture";
  return `${subtitleName(stream)}${SEPARATOR}${kind}`;
}

// Control, format and direction characters: library text must not move or hide what is drawn around it.
const UNSAFE =
  /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g;

function safeName(text: string | null): string | null {
  if (text === null) return null;
  const cleaned = text.replace(UNSAFE, " ").replace(/\s+/g, " ").trim();
  return cleaned.length === 0 ? null : cleaned.slice(0, MAX_ROW_TEXT);
}

/** The picture of a version: resolution and codec of its first video stream; null parts are left out. */
function pictureWords(source: MediaSource): (string | null)[] {
  const stream = source.streams.find((s) => s.kind === "VIDEO");
  if (stream === undefined) return [null, null];
  return [
    stream.height === null || stream.height < 1 ? null : `${stream.height}p`,
    codecWord(stream.codec),
  ];
}

function row(
  id: string,
  label: string,
  current: boolean,
  choice: PickerChoice,
): PickerRow {
  return { id, label, current, cost: switchCost(choice.kind), choice };
}

function picker(chip: PickerChip, rows: readonly PickerRow[]): Picker {
  const focus = rows.findIndex((r) => r.current);
  return {
    chip,
    rows,
    focusRow: focus < 0 ? 0 : focus,
    allRetune: rows.length > 0 && rows.every((r) => r.cost === "retune"),
  };
}

function audioPicker(source: MediaSource, playing: PlayingStream): Picker {
  const tracks = source.streams.filter((s) => s.kind === "AUDIO");
  const wanted = playing.audioIndex ?? source.defaultAudioIndex;
  const current =
    tracks.find((s) => s.index === wanted)?.index ?? tracks[0]?.index ?? null;
  const rows = tracks.map((stream) =>
    row(`audio:${stream.index}`, audioLabel(stream), stream.index === current, {
      kind: "audio",
      sourceId: source.id,
      index: stream.index,
      language: LanguageCodes.canonical(stream.language),
    }),
  );
  const playingRow = rows.find((r) => r.current);
  return picker(
    {
      label: "Audio",
      value: playingRow?.label ?? "Unknown",
      focusable: rows.length > 1,
    },
    rows,
  );
}

function subtitlePicker(source: MediaSource, playing: PlayingStream): Picker {
  const tracks = source.streams.filter((s) => s.kind === "SUBTITLE");
  if (tracks.length === 0) {
    return picker({ label: "Subtitles", value: "None", focusable: false }, []);
  }
  const wanted =
    playing.subtitle.kind === "track" ? playing.subtitle.index : null;
  const shown = tracks.find((s) => s.index === wanted);
  const rows: PickerRow[] = [
    row("subtitle:off", "Off", shown === undefined, { kind: "subtitleOff" }),
    ...tracks.map((stream) =>
      row(`subtitle:${stream.index}`, subtitleLabel(stream), stream === shown, {
        kind: "subtitle",
        index: stream.index,
        language: LanguageCodes.canonical(stream.language),
        hearingImpaired: flagsOf(stream).sdh,
        text: Codecs.isTextSubtitle(stream.codec),
      }),
    ),
    row("subtitle:default", "Server default", false, {
      kind: "subtitleServerDefault",
    }),
  ];
  return picker(
    {
      label: "Subtitles",
      value: shown === undefined ? "Off" : subtitleName(shown),
      focusable: true,
    },
    rows,
  );
}

function versionPicker(playing: PlayingStream, source: MediaSource): Picker {
  const rows = playing.sources.map((version, position) =>
    row(
      `version:${version.id.value}`,
      join([...pictureWords(version), safeName(version.name)]) ||
        `Version ${position + 1}`,
      version.id.value === source.id.value,
      { kind: "version", sourceId: version.id },
    ),
  );
  const picture = join(pictureWords(source)) || "Video";
  return picker(
    {
      label: "Version",
      value: playing.transcoding
        ? `Transcoding${SEPARATOR}${picture}`
        : picture,
      focusable: playing.sources.length > 1,
    },
    rows,
  );
}

/** The three chips and pickers for what plays now. Pure: the same stream gives the same answer. */
export function trackPickers(playing: PlayingStream): TrackPickers {
  const source =
    playing.sources.find((s) => s.id.value === playing.sourceId.value) ??
    playing.sources[0];
  if (source === undefined) {
    const none = (label: PickerChip["label"]): Picker =>
      picker({ label, value: "Unknown", focusable: false }, []);
    return {
      audio: none("Audio"),
      subtitles: none("Subtitles"),
      version: none("Version"),
    };
  }
  return {
    audio: audioPicker(source, playing),
    subtitles: subtitlePicker(source, playing),
    version: versionPicker(playing, source),
  };
}
