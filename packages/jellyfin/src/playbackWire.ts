/**
 * The playback-info decoder of issue #8: the wire shape of a `PlaybackInfo` answer (its `MediaSources`,
 * `PlaySessionId` and `ErrorCode`) and its mapping to the model (`MediaSource`, `MediaStreamInfo`).
 *
 * Ported from the Kotlin client (`PlaybackInfoDto`, `MediaSourceDto`, `MediaStreamDto`, `source`, `streams`, `stream`,
 * `number`, `reasons`, and the `STREAM_KINDS` and `DELIVERY_METHODS` tables).
 *
 * Decoding is deliberately strict about types, as `./itemWire` is: a field that is present with the wrong type fails
 * the whole answer as `NotJellyfin`, because a silent default would describe a file the server never said it has.
 * Missing, null and unknown fields are fine, except the fields that are not nullable on the Kotlin side (`Type` and the
 * three `Supports*` flags), where a present null is a wrong type. Two places are deliberately lenient and never fail an
 * answer: `TranscodeReasons` (an array, a comma-separated string, or nothing) and the video facts `Level` and `BitDepth`
 * (only a whole number in 32 bits is a fact). A blank `PlaySessionId` is no session; one the model refuses fails the
 * answer. No server text ever reaches an error: the only failure is `{ kind: "NotJellyfin", causes: [] }`.
 */

import {
  Codecs,
  failure,
  mediaSource,
  mediaSourceId,
  mediaStreamInfo,
  ok,
  PlaySessionId,
} from "@stationbreak/core";
import type {
  MediaServerError,
  MediaSource,
  MediaSourceId,
  MediaStreamInfo,
  ServerResult,
  StreamKind,
  SubtitleDelivery,
} from "@stationbreak/core";
import { runtimeOf } from "./itemWire";

/** The only failure this decoder produces; the shape is the port's `NotJellyfin` with no causes. */
const NOT_JELLYFIN: MediaServerError = { kind: "NotJellyfin", causes: [] };

/** A field that is present with the wrong type. Distinct from null (absent or null) and from every real value. */
const WRONG = Symbol("wrong");

type Wrong = typeof WRONG;

const INT32_MIN = -(2 ** 31);
const INT32_MAX = 2 ** 31 - 1;

/**
 * The track kinds the model holds, as the Kotlin table has them. A `Map`, never an object indexed by server text: a
 * `Type` named `__proto__` is an ordinary lookup that finds nothing. Anything else (a picture, a data track, an unknown
 * kind) is dropped.
 */
const STREAM_KINDS = new Map<string, StreamKind>([
  ["Video", "VIDEO"],
  ["Audio", "AUDIO"],
  ["Subtitle", "SUBTITLE"],
]);

/** How the server delivers a subtitle, as the Kotlin table has it. Anything else, a missing method included, is not
 * delivered. */
const DELIVERY_METHODS = new Map<string, SubtitleDelivery>([
  ["Embed", "IN_STREAM"],
  ["External", "SEPARATE"],
  ["Hls", "SEPARATE"],
  ["Encode", "BURNED_IN"],
]);

/** A decoded `PlaybackInfo` answer: the item's versions, the session to report under, and the server's error code. */
export interface PlaybackInfoAnswer {
  readonly sources: readonly MediaSource[];
  readonly playSessionId: PlaySessionId | null;
  readonly errorCode: string | null;
}

/**
 * One `PlaybackInfo` answer as the model's sources and session. The answer fails as a whole (`NotJellyfin`, no causes)
 * when the text is not JSON, when the root is not an object, or when any field the model keeps is present with the
 * wrong type.
 *
 * `errorCode` is passed on as the server sent it: turning a non-null one into a server error is the call's business,
 * not this decoder's. A `PlaySessionId` that is blank is no session; one that the model refuses (it holds characters
 * the model does not allow) fails the answer.
 */
export function decodePlaybackInfo(
  text: string,
): ServerResult<PlaybackInfoAnswer> {
  let root: unknown;
  try {
    root = JSON.parse(text) as unknown;
  } catch {
    return failure(NOT_JELLYFIN);
  }
  if (!isRecord(root)) return failure(NOT_JELLYFIN);

  const errorCode = textField(root, "ErrorCode");
  if (errorCode === WRONG) return failure(NOT_JELLYFIN);

  const sessionText = textField(root, "PlaySessionId");
  if (sessionText === WRONG) return failure(NOT_JELLYFIN);
  const playSessionId = playSessionOf(sessionText);
  if (playSessionId === WRONG) return failure(NOT_JELLYFIN);

  const rawSources = listField(root, "MediaSources");
  if (rawSources === WRONG) return failure(NOT_JELLYFIN);

  const sources: MediaSource[] = [];
  for (const raw of rawSources) {
    const source = toMediaSource(raw);
    if (source === WRONG) return failure(NOT_JELLYFIN);
    sources.push(source);
  }

  return ok({ sources, playSessionId, errorCode });
}

/**
 * The play session to report under: null when the server sent none or a blank one (as the Kotlin's `takeIf` on
 * `isNotBlank`), [WRONG] when it sent one the model refuses, because a session the app can't name is an answer it can't
 * use.
 */
function playSessionOf(text: string | null): PlaySessionId | null | Wrong {
  if (text === null) return null;
  if (isBlank(text)) return null;
  try {
    return new PlaySessionId(text);
  } catch {
    return WRONG;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Sources
// ---------------------------------------------------------------------------------------------------------------

/**
 * One version of the item as the model's source, or [WRONG] when it is not an object, its `Id` is not one the model
 * takes, or any field it sends has the wrong type. The server's file path and its play URLs are never read (R2).
 */
function toMediaSource(raw: unknown): MediaSource | Wrong {
  if (!isRecord(raw)) return WRONG;

  const idText = raw["Id"];
  if (typeof idText !== "string") return WRONG;
  const id = sourceIdOf(idText);
  if (id === null) return WRONG;

  const name = textField(raw, "Name");
  if (name === WRONG) return WRONG;
  const container = textField(raw, "Container");
  if (container === WRONG) return WRONG;

  const ticks = ticksField(raw, "RunTimeTicks");
  if (ticks === WRONG) return WRONG;

  const supportsDirectPlay = booleanField(raw, "SupportsDirectPlay");
  if (supportsDirectPlay === WRONG) return WRONG;
  const supportsDirectStream = booleanField(raw, "SupportsDirectStream");
  if (supportsDirectStream === WRONG) return WRONG;
  const supportsTranscoding = booleanField(raw, "SupportsTranscoding");
  if (supportsTranscoding === WRONG) return WRONG;

  const bitrateValue = wholeNumberField(raw, "Bitrate");
  if (bitrateValue === WRONG) return WRONG;
  const bitrate = bitrateValue === null ? null : clampBitrate(bitrateValue);

  const defaultAudioIndex = int32Field(raw, "DefaultAudioStreamIndex");
  if (defaultAudioIndex === WRONG) return WRONG;
  const defaultSubtitleIndex = int32Field(raw, "DefaultSubtitleStreamIndex");
  if (defaultSubtitleIndex === WRONG) return WRONG;

  const rawStreams = listField(raw, "MediaStreams");
  if (rawStreams === WRONG) return WRONG;
  const streams = streamsOf(rawStreams);
  if (streams === WRONG) return WRONG;

  return mediaSource(
    id,
    name,
    container,
    runtimeOf(ticks),
    supportsDirectPlay,
    supportsDirectStream,
    supportsTranscoding,
    streams,
    defaultAudioIndex,
    defaultSubtitleIndex,
    bitrate,
    reasonsOf(raw["TranscodeReasons"]),
  );
}

/** [text] as a media source id, or null when the model refuses it (a blank one, or one with a character it can't hold). */
function sourceIdOf(text: string): MediaSourceId | null {
  try {
    return mediaSourceId(text);
  } catch {
    return null;
  }
}

/** [value] clamped to 0 to 2^31 - 1, as the Kotlin's `coerceIn(0L, Int.MAX_VALUE.toLong()).toInt()` is. */
function clampBitrate(value: number): number {
  if (value < 0) return 0;
  return value > INT32_MAX ? INT32_MAX : value;
}

// ---------------------------------------------------------------------------------------------------------------
// Streams
// ---------------------------------------------------------------------------------------------------------------

/** The fields of one track the model needs, read before the track is kept or dropped. */
interface RawStream {
  readonly index: number | null;
  readonly kind: StreamKind | null;
  readonly codec: string | null;
  readonly language: string | null;
  readonly channels: number | null;
  readonly width: number | null;
  readonly height: number | null;
  readonly isExternal: boolean;
  readonly isDefault: boolean;
  readonly isForced: boolean;
  readonly delivery: SubtitleDelivery;
  readonly profile: string | null;
  readonly level: number | null;
  readonly bitDepth: number | null;
}

/**
 * The tracks of a source as the model's streams: video, audio and subtitle tracks only, in the server's order, or
 * [WRONG] when any entry is not an object or any field of one has the wrong type (also on a track that is then
 * dropped, as the Kotlin reads the whole answer before it maps it).
 *
 * A track with no `Index` can't be chosen or addressed, so it is dropped; it still holds its place in the count of its
 * kind, because it is still a track of the file. Each embedded track gets its 0-based position among the embedded
 * tracks of its kind, counted over the list as the server sent it; an external subtitle is not in the file, so its
 * position is null.
 */
function streamsOf(
  raws: readonly unknown[],
): readonly MediaStreamInfo[] | Wrong {
  const seen = new Map<StreamKind, number>();
  const streams: MediaStreamInfo[] = [];

  for (const raw of raws) {
    const entry = readStream(raw);
    if (entry === WRONG) return WRONG;
    if (entry.kind === null) continue;

    const kind: StreamKind = entry.kind;
    const external = kind === "SUBTITLE" && entry.isExternal;
    let position: number | null = null;
    if (!external) {
      const counted = seen.get(kind) ?? 0;
      seen.set(kind, counted + 1);
      position = counted;
    }

    if (entry.index === null) continue;

    const video = kind === "VIDEO";
    streams.push(
      mediaStreamInfo(
        entry.index,
        kind,
        Codecs.normalize(entry.codec),
        entry.language,
        entry.channels,
        entry.width,
        entry.height,
        entry.isExternal,
        entry.isDefault,
        entry.isForced,
        kind === "SUBTITLE" ? entry.delivery : null,
        position,
        video ? Codecs.normalize(entry.profile) : null,
        video ? entry.level : null,
        video ? entry.bitDepth : null,
      ),
    );
  }

  return streams;
}

/**
 * One track as its read fields, or [WRONG] when it is not an object or a field it sends has the wrong type. `Type` is
 * text and is kept as text: an unknown type is an unknown value (`kind` null, the track is dropped), never an error.
 * `Level` and `BitDepth` are read leniently ([int32Number]): anything but a whole number in 32 bits is no fact.
 */
function readStream(raw: unknown): RawStream | Wrong {
  if (!isRecord(raw)) return WRONG;

  const type = requiredTextField(raw, "Type", "");
  if (type === WRONG) return WRONG;
  const codec = textField(raw, "Codec");
  if (codec === WRONG) return WRONG;
  const language = textField(raw, "Language");
  if (language === WRONG) return WRONG;
  const deliveryMethod = textField(raw, "DeliveryMethod");
  if (deliveryMethod === WRONG) return WRONG;
  const profile = textField(raw, "Profile");
  if (profile === WRONG) return WRONG;

  const index = int32Field(raw, "Index");
  if (index === WRONG) return WRONG;
  const channels = int32Field(raw, "Channels");
  if (channels === WRONG) return WRONG;
  const width = int32Field(raw, "Width");
  if (width === WRONG) return WRONG;
  const height = int32Field(raw, "Height");
  if (height === WRONG) return WRONG;

  const isExternal = booleanField(raw, "IsExternal");
  if (isExternal === WRONG) return WRONG;
  const isDefault = booleanField(raw, "IsDefault");
  if (isDefault === WRONG) return WRONG;
  const isForced = booleanField(raw, "IsForced");
  if (isForced === WRONG) return WRONG;

  return {
    index,
    kind: STREAM_KINDS.get(type) ?? null,
    codec,
    language,
    channels,
    width,
    height,
    isExternal,
    isDefault,
    isForced,
    delivery: DELIVERY_METHODS.get(deliveryMethod ?? "") ?? "NONE",
    profile,
    level: int32Number(raw["Level"]),
    bitDepth: int32Number(raw["BitDepth"]),
  };
}

/**
 * A `Level` or `BitDepth` as the Kotlin's `number()` reads it: a JSON number that is a whole number in 32 bits, else
 * null. A string, a fraction or anything else is no fact, never an error: one odd value on a track must not fail the
 * answer.
 */
function int32Number(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value)) return null;
  return value >= INT32_MIN && value <= INT32_MAX ? value : null;
}

// ---------------------------------------------------------------------------------------------------------------
// Transcode reasons
// ---------------------------------------------------------------------------------------------------------------

/**
 * The `TranscodeReasons` the server gave, read as leniently as the Kotlin's `reasons()`: an array gives its string
 * entries (any other entry is ignored), a string is split on `,` with each part trimmed and empties dropped, and
 * anything else gives the empty set. Nothing here can fail an answer.
 */
function reasonsOf(value: unknown): ReadonlySet<string> {
  const reasons = new Set<string>();

  if (Array.isArray(value)) {
    for (const entry of value) {
      if (typeof entry === "string") reasons.add(entry);
    }
    return reasons;
  }

  if (typeof value === "string") {
    for (const part of value.split(",")) {
      const reason = trimWhitespace(part);
      if (reason.length > 0) reasons.add(reason);
    }
  }

  return reasons;
}

// ---------------------------------------------------------------------------------------------------------------
// Fields
// ---------------------------------------------------------------------------------------------------------------

/** A string field: the text, null when absent or null, [WRONG] for any other type. */
function textField(
  source: Record<string, unknown>,
  key: string,
): string | null | Wrong {
  const value = source[key];
  if (value === undefined || value === null) return null;
  return typeof value === "string" ? value : WRONG;
}

/**
 * A string field of a Kotlin field that is not nullable: the text, [whenAbsent] when the server left it out, [WRONG]
 * when it is present as null or as any other type.
 */
function requiredTextField(
  source: Record<string, unknown>,
  key: string,
  whenAbsent: string,
): string | Wrong {
  const value = source[key];
  if (value === undefined) return whenAbsent;
  return typeof value === "string" ? value : WRONG;
}

/** A boolean field: the flag, false when absent, [WRONG] for null or any other type (the Kotlin field is not nullable). */
function booleanField(
  source: Record<string, unknown>,
  key: string,
): boolean | Wrong {
  const value = source[key];
  if (value === undefined) return false;
  return typeof value === "boolean" ? value : WRONG;
}

/** A whole-number field with no 32-bit limit: the number, null when absent or null, [WRONG] for any other type or a fraction. */
function wholeNumberField(
  source: Record<string, unknown>,
  key: string,
): number | null | Wrong {
  const value = source[key];
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isInteger(value)) return WRONG;
  return value;
}

/**
 * An `Int` field: a whole number from -2^31 to 2^31 - 1, null when absent or null, [WRONG] for any other type, a
 * fraction or a value outside 32 bits. `JSON.parse` has already read a literal such as `2e3` or `1.0` as the whole number
 * it is, so those pass here.
 */
function int32Field(
  source: Record<string, unknown>,
  key: string,
): number | null | Wrong {
  const value = source[key];
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isInteger(value)) return WRONG;
  if (value < INT32_MIN || value > INT32_MAX) return WRONG;
  return value;
}

/**
 * A `Long` tick count: a whole number, null when absent or null, or when it is above `Number.MAX_SAFE_INTEGER` and so
 * cannot be trusted after `JSON.parse` rounded it. Any other type is [WRONG].
 */
function ticksField(
  source: Record<string, unknown>,
  key: string,
): number | null | Wrong {
  const value = source[key];
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isInteger(value)) return WRONG;
  return value > Number.MAX_SAFE_INTEGER ? null : value;
}

/** An array field: the entries, empty when absent or null, [WRONG] for any other type. */
function listField(
  source: Record<string, unknown>,
  key: string,
): readonly unknown[] | Wrong {
  const value = source[key];
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : WRONG;
}

// ---------------------------------------------------------------------------------------------------------------
// Blank and whitespace
// ---------------------------------------------------------------------------------------------------------------

/** Kotlin's `Char.isWhitespace`, spelled as `ids.ts` spells it: what "blank" means to Kotlin, never what `trim` means. */
function isWhitespace(code: number): boolean {
  switch (code) {
    case 0x09:
    case 0x0a:
    case 0x0b:
    case 0x0c:
    case 0x0d:
    case 0x20:
    case 0x1680:
    case 0x205f:
    case 0x3000:
      return true;
    default:
      return (
        (code >= 0x1c && code <= 0x1f) ||
        (code >= 0x2000 && code <= 0x2006) ||
        (code >= 0x2008 && code <= 0x200a) ||
        code === 0x2028 ||
        code === 0x2029
      );
  }
}

/** Kotlin's `CharSequence.isBlank`: true for an empty text and one of whitespace only. */
function isBlank(text: string): boolean {
  for (let index = 0; index < text.length; index++) {
    if (!isWhitespace(text.charCodeAt(index))) return false;
  }
  return true;
}

/** The text without whitespace at either end, as Kotlin's `String.trim()` removes it. */
function trimWhitespace(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && isWhitespace(text.charCodeAt(start))) start++;
  while (end > start && isWhitespace(text.charCodeAt(end - 1))) end--;
  return text.slice(start, end);
}

// ---------------------------------------------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------------------------------------------

/** Whether [value] is a JSON object: not null, not an array, and not a primitive. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
