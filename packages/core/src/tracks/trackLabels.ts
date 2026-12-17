// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// THE WORDS OF A TRACK ROW, as the Fire reference writes them (v1.0.0, feature/live/.../ui/StreamLabels.kt: `StreamFigures`,
// `flagWords`, `editionName`, `pickerTexts`). Pure text rules over server metadata: nothing here touches React, storage or the clock.

import type { TrackFlags } from "../model/trackFlags";

export const SEPARATOR = " · ";

/** "Commentary", "With sound descriptions" (SDH), "Foreign parts only" (forced), in that order. */
export function flagWords(flags: TrackFlags): string[] {
  const words: string[] = [];
  if (flags.commentary) words.push("Commentary");
  if (flags.sdh) words.push("With sound descriptions");
  if (flags.forced) words.push("Foreign parts only");
  return words;
}

const WIDTH_TIERS: readonly (readonly [number, number])[] = [
  [3600, 2160],
  [2400, 1440],
  [1800, 1080],
  [1200, 720],
];
const HEIGHT_TIERS: readonly (readonly [number, number])[] = [
  [2000, 2160],
  [1300, 1440],
  [1000, 1080],
  [700, 720],
];
const LAYOUTS: ReadonlyMap<number, string> = new Map([
  [1, "1.0"],
  [2, "2.0"],
  [3, "2.1"],
  [4, "4.0"],
  [5, "5.0"],
  [6, "5.1"],
  [7, "6.1"],
  [8, "7.1"],
]);
const VIDEO_CODECS: ReadonlyMap<string, string> = new Map([
  ["hevc", "HEVC"],
  ["h264", "H.264"],
  ["av1", "AV1"],
  ["vp9", "VP9"],
  ["mpeg2video", "MPEG-2"],
]);
const AUDIO_CODECS: ReadonlyMap<string, string> = new Map([
  ["truehd", "TrueHD"],
  ["opus", "Opus"],
  ["flac", "FLAC"],
  ["eac3", "EAC3"],
  ["ac3", "AC3"],
  ["aac", "AAC"],
  ["dts", "DTS"],
  ["mp3", "MP3"],
]);

const tier = (
  size: number | null,
  tiers: readonly (readonly [number, number])[],
): number | null =>
  size === null ? null : (tiers.find(([least]) => size >= least)?.[1] ?? null);

/**
 * "1080p". A film is cropped to its own shape, so the height alone mislabels it (1920 by 800 is 1080p): the tier is the
 * larger of what the width and the height say, and a small picture says its own height.
 */
export function resolution(
  width: number | null,
  height: number | null,
): string | null {
  const best = Math.max(
    tier(width, WIDTH_TIERS) ?? 0,
    tier(height, HEIGHT_TIERS) ?? 0,
  );
  const shown = best > 0 ? best : height !== null && height > 0 ? height : null;
  return shown === null ? null : `${shown}p`;
}

/** "5.1": the channel count as a layout, "6ch" for a count with no name; null when it is not known. */
export function layout(channels: number | null): string | null {
  if (channels === null || channels <= 0) return null;
  return LAYOUTS.get(channels) ?? `${channels}ch`;
}

/** "8 Mbps" (one decimal under 10, "8.4 Mbps"); null when the bitrate is not known. */
export function bitrate(bitsPerSecond: number | null): string | null {
  if (bitsPerSecond === null || bitsPerSecond <= 0) return null;
  const mbps = bitsPerSecond / 1_000_000;
  const shown =
    mbps >= 10 ? `${Math.round(mbps)}` : mbps.toFixed(1).replace(/\.0$/, "");
  return `${shown} Mbps`;
}

export function videoCodec(codec: string): string {
  return VIDEO_CODECS.get(codec.toLowerCase()) ?? codec.toUpperCase();
}

export function audioCodec(codec: string | null): string | null {
  if (codec === null) return null;
  const name = codec.toLowerCase();
  return AUDIO_CODECS.get(name) ?? name.toUpperCase();
}

/** All of [text]'s letters and digits, lower-case, with nothing between them: case and punctuation tell nothing apart. */
const squeeze = (text: string): string =>
  text.replace(/[^\p{L}\p{Nd}]/gu, "").toLowerCase();

const wordsOf = (text: string): string[] =>
  text
    .split(/\s+/)
    .map(squeeze)
    .filter((word) => word.length > 0);

const MAX_NAME = 40;
const DOTTED = /\w\.\w/g;
const EXTENSION = /\.(mkv|mp4|m4v|avi|mov|wmv|ts|webm)$/i;

/**
 * A name that is a file's, not an edition's: an underscore, a `[tag]`, two or more dots inside words
 * (`Movie.Name.2019.1080p`), a video file extension, or longer than 40 characters. "Director's Cut" is not.
 */
function isFileName(name: string): boolean {
  return (
    name.includes("_") ||
    name.includes("[") ||
    name.includes("]") ||
    name.length > MAX_NAME ||
    (name.match(DOTTED)?.length ?? 0) >= 2 ||
    EXTENSION.test(name)
  );
}

/**
 * Whether a version's own [name] says something more: not the resolution or codec again ([said]), not the programme's or
 * episode's title ([titles]), and not a file name.
 */
export function isEditionName(
  name: string,
  said: readonly string[],
  titles: readonly string[],
): boolean {
  const words = wordsOf(name);
  const saidWords = new Set(said.flatMap(wordsOf));
  const repeats = words.length === 0 || words.every((w) => saidWords.has(w));
  const isTitle = titles.some((t) => squeeze(t) === squeeze(name));
  return !repeats && !isTitle && !isFileName(name);
}

// How the server's own track titles name the flags that the rows say in plain words.
const SERVER_FLAG_NAMES: ReadonlySet<string> = new Set(["forced", "sdh"]);

/** A title tells twins apart only if it says something the row does not: not a bare number, not words it has, not a flag's name. */
const informs = (title: string, text: string): boolean =>
  /\p{L}/u.test(title) &&
  !text.toLowerCase().includes(title.toLowerCase()) &&
  !SERVER_FLAG_NAMES.has(title.toLowerCase());

/**
 * The texts of a whole picker, each row told apart from its twins: two rows that read the same take what sets them apart
 * after the text ([extras]: a track's own title, a version's bitrate), and ones still equal take " · 2", " · 3" by their
 * place among them. The first of twins nothing sets apart stays as it is; a row nobody shares a text with is unchanged.
 */
export function toldApart(
  texts: readonly string[],
  extras: readonly (string | null)[],
): string[] {
  const count = (list: readonly string[], text: string): number =>
    list.filter((t) => t === text).length;
  const told = texts.map((text, i) => {
    const extra = extras[i]?.trim();
    return count(texts, text) > 1 && extra && informs(extra, text)
      ? text + SEPARATOR + extra
      : text;
  });
  const seen = new Map<string, number>();
  return told.map((text) => {
    const place = (seen.get(text) ?? 0) + 1;
    seen.set(text, place);
    return count(told, text) > 1 && place > 1 ? text + SEPARATOR + place : text;
  });
}
