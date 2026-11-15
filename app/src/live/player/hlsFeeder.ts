// Feeds an HLS stream to a media source: the app fetches the playlists and the segments itself (in MSE mode the player
// does no HLS of its own, spike docs/spikes/vega-player.md) and appends them to a buffer. No React or Vega imports: the
// network and the buffer are passed in, so it runs under Jest.
//
// Privacy: no error carries a URL, a header or any text the server or the platform said. Request headers (which may
// hold a token) go only to the playlist's own origin: a playlist that names another origin is refused.

export type FeederErrorKind =
  /** A playlist could not be fetched or was refused. */
  | "playlist"
  /** The init segment or a media segment could not be fetched. */
  | "segment"
  /** The request itself failed (no connection, timeout). */
  | "network"
  /** The playlist is not one this feeder can play (not HLS, encrypted, byte ranges, another origin). */
  | "format"
  /** The buffer refused the data. */
  | "append";

const MESSAGES: Readonly<Record<FeederErrorKind, string>> = {
  playlist: "The stream's playlist could not be loaded.",
  segment: "A part of the stream could not be loaded.",
  network: "The stream could not be reached.",
  format: "The stream is not in a form this app can play.",
  append: "The player could not take the stream.",
};

/** A typed failure with fixed text. `status` is the HTTP status when there was an answer, else null. */
export class FeederError extends Error {
  readonly kind: FeederErrorKind;

  readonly status: number | null;

  constructor(kind: FeederErrorKind, status: number | null = null) {
    super(MESSAGES[kind]);
    this.name = "FeederError";
    this.kind = kind;
    this.status = status;
  }
}

export interface FeederResponse {
  readonly ok: boolean;
  readonly status: number;
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

/** The platform's `fetch`, as far as the feeder uses it. */
export type FeederFetch = (
  url: string,
  init: {
    readonly headers: Readonly<Record<string, string>>;
    /** True for the init segment (`EXT-X-MAP`): the one fetch that is small by nature, so it may be capped small. */
    readonly initSegment?: boolean;
  },
) => Promise<FeederResponse>;

export interface FeederSink {
  /** Appends data and resolves when the buffer has taken it. */
  append(data: ArrayBuffer): Promise<void>;
  endOfStream(): void;
}

// ---------------------------------------------------------------------------------------------------------------
// URLs
// ---------------------------------------------------------------------------------------------------------------

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/** `scheme://authority` of an absolute URL, or null. */
function originOf(url: string): string | null {
  const match = /^([a-z][a-z0-9+.-]*:\/\/[^/?#]*)/i.exec(url);
  return match === null ? null : match[1].toLowerCase();
}

function removeDotSegments(path: string): string {
  const out: string[] = [];
  for (const part of path.split("/")) {
    if (part === ".") continue;
    if (part === "..") {
      if (out.length > 1) out.pop();
    } else {
      out.push(part);
    }
  }
  return out.join("/");
}

/** `ref` as an absolute URL, resolved against the absolute URL `base` (RFC 3986, enough for playlists). */
export function resolveUrl(base: string, ref: string): string {
  if (SCHEME.test(ref)) return ref;
  const origin = originOf(base) ?? "";
  if (ref.startsWith("//")) {
    return `${origin.slice(0, origin.indexOf(":") + 1)}${ref}`;
  }
  const rest = base.slice(origin.length).split(/[?#]/)[0];
  const refPath = /^[^?#]*/.exec(ref)?.[0] ?? "";
  const refTail = ref.slice(refPath.length);
  const dir = rest.slice(0, rest.lastIndexOf("/") + 1);
  const path = ref.startsWith("/") ? refPath : `${dir}${refPath}`;
  return `${origin}${removeDotSegments(path)}${refTail}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Playlists
// ---------------------------------------------------------------------------------------------------------------

export interface Segment {
  readonly url: string;
  readonly durationMs: number;
}

export type ParsedPlaylist =
  | { readonly kind: "master"; readonly variantUrl: string }
  | {
      readonly kind: "media";
      readonly initUrl: string | null;
      readonly segments: readonly Segment[];
    };

/** The longest segment the feeder will plan on (a server's target duration is a few seconds; this is generous). */
export const MAX_SEGMENT_DURATION_MS = 60_000;
/** The most segments in one playlist: 20 000 of 3 s is over 16 hours. A longer list is not one this app plays. */
export const MAX_SEGMENTS = 20_000;

/** The most lines a playlist may have: a few per segment (#EXTINF, the URI, an odd tag) and a header. */
export const MAX_PLAYLIST_LINES = 4 * MAX_SEGMENTS + 64;

/**
 * The attributes of an `#EXT-X-...:` tag line, `NAME=value` pairs separated by commas, a quoted value being able to hold
 * commas. Null when the list is malformed (a bare name, an unterminated quote, a repeated name), so that nothing is
 * guessed from it. Names are upper-cased; a quoted value is returned without its quotes.
 */
function attributes(list: string): ReadonlyMap<string, string> | null {
  const out = new Map<string, string>();
  let at = 0;
  while (at < list.length) {
    const eq = list.indexOf("=", at);
    if (eq <= at) return null;
    const name = list.slice(at, eq);
    if (!/^[A-Za-z0-9-]+$/.test(name)) return null;
    let value: string;
    if (list[eq + 1] === '"') {
      const close = list.indexOf('"', eq + 2);
      if (close < 0) return null;
      value = list.slice(eq + 2, close);
      at = close + 1;
    } else {
      const comma = list.indexOf(",", eq + 1);
      const end = comma < 0 ? list.length : comma;
      value = list.slice(eq + 1, end);
      at = end;
    }
    const key = name.toUpperCase();
    if (out.has(key)) return null;
    out.set(key, value);
    if (at < list.length) {
      if (list[at] !== ",") return null;
      at++;
    }
  }
  return out;
}

/**
 * Reads a master playlist (its first variant) or a media playlist (init segment and segments with their lengths).
 * `baseUrl` is the playlist's own URL. A reference to another origin is a format error.
 */
export function parsePlaylist(text: string, baseUrl: string): ParsedPlaylist {
  // Counted before anything is split: MAX_SEGMENTS bounds the URIs, but a body of empty lines would otherwise build millions of
  // strings first (crew:security review of #96). A media playlist has a few lines per segment.
  let lineCount = 1;
  for (let at = text.indexOf("\n"); at >= 0; at = text.indexOf("\n", at + 1)) {
    lineCount++;
    if (lineCount > MAX_PLAYLIST_LINES) throw new FeederError("format");
  }
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  if (lines[0] !== "#EXTM3U") throw new FeederError("format");
  const origin = originOf(baseUrl);
  const local = (ref: string): string => {
    const url = resolveUrl(baseUrl, ref);
    if (originOf(url) !== origin) throw new FeederError("format");
    return url;
  };

  const variant = lines.findIndex((l) => l.startsWith("#EXT-X-STREAM-INF:"));
  if (variant >= 0) {
    let uri: string | undefined;
    for (let i = variant + 1; i < lines.length && uri === undefined; i++) {
      if (lines[i] !== "" && !lines[i].startsWith("#")) uri = lines[i];
    }
    if (uri === undefined) throw new FeederError("format");
    return { kind: "master", variantUrl: local(uri) };
  }

  let initUrl: string | null = null;
  let pending: number | null = null;
  const segments: Segment[] = [];
  for (const line of lines) {
    if (line.startsWith("#EXT-X-MAP:")) {
      const map = attributes(line.slice("#EXT-X-MAP:".length));
      const uri = map?.get("URI");
      // A byte range makes the init segment part of a file: not supported.
      if (map === null || uri === undefined || map.has("BYTERANGE")) {
        throw new FeederError("format");
      }
      initUrl = local(uri);
    } else if (line.startsWith("#EXT-X-BYTERANGE")) {
      throw new FeederError("format");
    } else if (line.startsWith("#EXT-X-KEY:")) {
      // Only "no encryption" is played, and only when the tag says so by itself: a `METHOD=NONE` text inside another
      // attribute's value is not it.
      const key = attributes(line.slice("#EXT-X-KEY:".length));
      if (key === null || key.size !== 1 || key.get("METHOD") !== "NONE") {
        throw new FeederError("format");
      }
    } else if (line.startsWith("#EXTINF:")) {
      // A decimal number of seconds, then an optional title after a comma: nothing like `1e999`, `Infinity` or a sign.
      const match = /^#EXTINF:(\d{1,6}(?:\.\d{1,9})?)(?:,.*)?$/.exec(line);
      if (match === null) throw new FeederError("format");
      const ms = Math.round(Number.parseFloat(match[1]) * 1000);
      if (!Number.isFinite(ms) || ms > MAX_SEGMENT_DURATION_MS) {
        throw new FeederError("format");
      }
      pending = ms;
    } else if (line !== "" && !line.startsWith("#")) {
      if (pending === null || segments.length >= MAX_SEGMENTS) {
        throw new FeederError("format");
      }
      segments.push({ url: local(line), durationMs: pending });
      pending = null;
    }
  }
  if (segments.length === 0) throw new FeederError("format");
  return { kind: "media", initUrl, segments };
}

/** The index of the segment holding `offsetMs`: the first for a negative offset, the last for one past the end. */
export function startSegmentIndex(
  segments: readonly Segment[],
  offsetMs: number,
): number {
  let start = 0;
  for (let i = 0; i < segments.length - 1; i++) {
    if (start + segments[i].durationMs > offsetMs) return i;
    start += segments[i].durationMs;
  }
  return segments.length - 1;
}

// ---------------------------------------------------------------------------------------------------------------
// The feed
// ---------------------------------------------------------------------------------------------------------------

/** How far ahead of the picture the buffer is kept (the spike's value). */
export const MAX_AHEAD_MS = 16_000;
/** How long to wait before asking again whether the buffer has room. */
export const BACKPRESSURE_WAIT_MS = 500;

export interface FeederOptions {
  readonly fetch: FeederFetch;
  readonly sink: FeederSink;
  readonly playlistUrl: string;
  /** Sent with every request, to the playlist's origin only. */
  readonly headers: Readonly<Record<string, string>>;
  /** Where in the media the picture should start; the feed begins at the segment holding it. */
  readonly startOffsetMs: number;
  /** Asked before every request and after every answer: true stops the feed with nothing more sent or appended. */
  readonly isCancelled: () => boolean;
  /** How much the player has buffered beyond its position. */
  readonly bufferedAheadMs: () => number;
  readonly sleep: (ms: number) => Promise<void>;
  /** Called once, after the first media segment is appended, with where that segment starts in the media. */
  readonly onFirstSegment?: (segmentStartMs: number) => void;
}

async function get(
  fetchFn: FeederFetch,
  url: string,
  headers: Readonly<Record<string, string>>,
  failure: "playlist" | "segment",
  initSegment = false,
): Promise<FeederResponse> {
  let response: FeederResponse;
  try {
    response = await fetchFn(url, { headers, initSegment });
  } catch {
    // The platform's message could hold the URL.
    throw new FeederError("network");
  }
  if (!response.ok) throw new FeederError(failure, response.status);
  return response;
}

async function body<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch {
    throw new FeederError("network");
  }
}

async function append(sink: FeederSink, data: ArrayBuffer): Promise<void> {
  try {
    await sink.append(data);
  } catch {
    throw new FeederError("append");
  }
}

/**
 * Plays the stream into `sink`: the playlist (a master first, if it is one), the init segment, then the segments from the
 * one holding `startOffsetMs` to the end, then `endOfStream`. Resolves "cancelled" (nothing more is requested or
 * appended, and the stream is not ended) or "ended"; rejects with a [FeederError] on the first failure and asks for
 * nothing after it.
 */
export async function runFeeder(
  options: FeederOptions,
): Promise<"ended" | "cancelled"> {
  const { fetch: fetchFn, sink, headers, isCancelled } = options;
  if (isCancelled()) return "cancelled";

  let url = options.playlistUrl;
  let playlist: ParsedPlaylist | null = null;
  // At most a master and the media playlist it names.
  for (let hop = 0; hop < 2 && playlist?.kind !== "media"; hop++) {
    const response = await get(fetchFn, url, headers, "playlist");
    const text = await body(() => response.text());
    if (isCancelled()) return "cancelled";
    playlist = parsePlaylist(text, url);
    if (playlist.kind === "master") url = playlist.variantUrl;
  }
  if (playlist === null || playlist.kind !== "media") {
    throw new FeederError("format");
  }

  if (playlist.initUrl !== null) {
    const response = await get(
      fetchFn,
      playlist.initUrl,
      headers,
      "segment",
      true,
    );
    const data = await body(() => response.arrayBuffer());
    if (isCancelled()) return "cancelled";
    await append(sink, data);
    if (isCancelled()) return "cancelled";
  }

  const { segments } = playlist;
  const first = startSegmentIndex(segments, options.startOffsetMs);
  let segmentStartMs = 0;
  for (let i = 0; i < first; i++) segmentStartMs += segments[i].durationMs;
  const firstStartMs = segmentStartMs;

  for (let i = first; i < segments.length; i++) {
    while (options.bufferedAheadMs() >= MAX_AHEAD_MS) {
      if (isCancelled()) return "cancelled";
      await options.sleep(BACKPRESSURE_WAIT_MS);
    }
    if (isCancelled()) return "cancelled";
    const response = await get(fetchFn, segments[i].url, headers, "segment");
    const data = await body(() => response.arrayBuffer());
    if (isCancelled()) return "cancelled";
    await append(sink, data);
    if (isCancelled()) return "cancelled";
    if (i === first) options.onFirstSegment?.(firstStartMs);
  }

  sink.endOfStream();
  return "ended";
}
