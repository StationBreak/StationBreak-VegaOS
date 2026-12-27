// Shaka Player fetches playlists and segments through "scheme plugins": for every URI it wants, it calls the plugin
// registered for that URI's scheme. This module builds the plugin the app registers for "http" and "https", so that
// Shaka fetches through the same `StreamFetch` the app's own HLS feeder used (for a signed-in server stream that fetch
// carries the token inside the Jellyfin client; the app never holds it).
//
// Privacy: nothing is ever sent to any origin but the playlist's own. A URI on another origin is refused before the
// fetch, and no error this module builds carries a URL, a header or any text the server said. Shaka's own request
// headers are ignored: only the headers handed to [makeShakaFetch] are sent.
//
// Shaka itself is not imported (Jest cannot load it): the abortable operation and the error type are passed in.

import { yieldNow } from "../../data/yieldNow";
import { trace } from "../../debugTrace";
import {
  MAX_PLAYLIST_BYTES,
  type StreamFetch,
  type StreamResponse,
} from "../streamFetch";

/** The part of Shaka's request the plugin reads. */
export interface ShakaRequestLike {
  readonly uris: readonly string[];
  /** Shaka's own request headers: never sent, only looked at for a byte range (see below). */
  readonly headers?: Readonly<Record<string, string>>;
  /** "GET", or "HEAD" when Shaka only wants headers. */
  readonly method?: string;
}

/** Shaka's `shaka.net.NetworkingEngine.RequestType.MANIFEST`: a playlist (HLS master and media playlists alike). */
export const MANIFEST_REQUEST = 0;
/** Shaka's `RequestType.SEGMENT`: a media or init segment. */
export const SEGMENT_REQUEST = 1;

/**
 * The longest request URI. Jellyfin's absolute segment and playlist URLs are under 1 KiB. Shaka keeps resolved URIs
 * (an init segment's, every fetched segment's) for the whole tune, so their length is bounded here.
 */
export const MAX_REQUEST_URI = 2048;

/** The longest segment a playlist may name (a server's target duration is a few seconds; this is generous). */
export const MAX_SEGMENT_DURATION_MS = 60_000;
/** The most segments in one playlist: 20 000 of 3 s is over 16 hours. A longer list is not one this app plays. */
export const MAX_SEGMENTS = 20_000;
/** The most lines a playlist may have: a few per segment (#EXTINF, the URI, an odd tag) and a header. */
export const MAX_PLAYLIST_LINES = 4 * MAX_SEGMENTS + 64;
/** The most of each variant tag a master playlist may have. Jellyfin's has one or two variants. */
export const MAX_VARIANT_TAGS = 4;
/**
 * The shortest a segment may be, but for one (the last of an item is often short). Near-zero durations would make
 * Shaka fetch, resolve and keep every segment of a playlist in one burst.
 */
export const MIN_SEGMENT_DURATION_MS = 500;

/** Tags a playlist has at most once (Jellyfin's do). Shaka keeps every tag line, so repeats are refused. */
const ONCE_TAGS: ReadonlySet<string> = new Set([
  "#EXTM3U",
  "#EXT-X-VERSION",
  "#EXT-X-INDEPENDENT-SEGMENTS",
  "#EXT-X-PLAYLIST-TYPE",
  "#EXT-X-TARGETDURATION",
  "#EXT-X-MEDIA-SEQUENCE",
  "#EXT-X-DISCONTINUITY-SEQUENCE",
  "#EXT-X-ENDLIST",
]);

/** The most EXT-X-MAP tags: Shaka resolves and keeps each one at once. Jellyfin's playlist has one. */
export const MAX_MAP_TAGS = 4;
/** The most EXT-X-DISCONTINUITY tags. Jellyfin's playlists have none. */
export const MAX_DISCONTINUITIES = 16;

/** Tags that take no value: Shaka would keep any attributes given to them, so they must stand alone. */
const BARE_TAGS: ReadonlySet<string> = new Set([
  "#EXTM3U",
  "#EXT-X-INDEPENDENT-SEGMENTS",
  "#EXT-X-DISCONTINUITY",
  "#EXT-X-ENDLIST",
]);
/**
 * The longest line of any kind. Jellyfin's longest (an EXT-X-MAP, an EXT-X-STREAM-INF, a segment URI with its query)
 * is under 1 KiB. URI lines are bounded too: Shaka keeps copies of a variant's URI for the whole tune.
 */
export const MAX_LINE = 4096;
/**
 * The most attribute-parsing work a playlist may cost Shaka, as the sum of each tag line's length squared: Shaka's
 * attribute parser rescans the rest of a line for every attribute, so a line's cost grows with its length squared.
 * Jellyfin's 22-character EXTINF lines cost about 5 million for 10 000 segments.
 */
export const MAX_TAG_WORK = 20_000_000;

/**
 * The only tags a playlist may carry: those of Jellyfin's master and on-demand media playlists, and a few harmless
 * standard ones. Shaka reads any line starting "#EXT" as a tag; any other tag (keys, session keys, variables, date
 * ranges, content steering, parts, skips, ...) makes Shaka fetch, keep or compute more than the playlist's size, so it
 * is refused. Lines starting "#" without "EXT" are comments, which Shaka ignores.
 */
const ALLOWED_TAGS: ReadonlySet<string> = new Set([
  "#EXTM3U",
  "#EXT-X-VERSION",
  "#EXT-X-INDEPENDENT-SEGMENTS",
  "#EXT-X-STREAM-INF",
  "#EXT-X-I-FRAME-STREAM-INF",
  "#EXT-X-IMAGE-STREAM-INF",
  "#EXT-X-PLAYLIST-TYPE",
  "#EXT-X-TARGETDURATION",
  "#EXT-X-MEDIA-SEQUENCE",
  "#EXT-X-DISCONTINUITY-SEQUENCE",
  "#EXT-X-DISCONTINUITY",
  "#EXT-X-MAP",
  "#EXTINF",
  "#EXT-X-ENDLIST",
]);

/** Variant tags: Shaka builds and keeps state for each, so their count is bounded. */
const VARIANT_TAGS: ReadonlySet<string> = new Set([
  "#EXT-X-STREAM-INF",
  "#EXT-X-I-FRAME-STREAM-INF",
  "#EXT-X-IMAGE-STREAM-INF",
]);

/** Exactly what Shaka reads as a segment's duration (its `^([^,=]+)(?:,|$)` on the tag's value), lines untrimmed. */
const EXTINF = /^#EXTINF:([^,=]+)(?:,|$)/;

/**
 * Whether a playlist is one this app plays, checked before Shaka parses it (Shaka bounds none of this, and a hostile
 * playlist within the client's 8 MiB cap could otherwise exhaust a 1 GB device or hang the JS thread):
 * - lines counted as Shaka splits them ("\r\n", a lone "\r" and "\n"): at most MAX_PLAYLIST_LINES;
 * - at most MAX_PLAYLIST_BYTES, and every line at most MAX_LINE long;
 * - only ALLOWED_TAGS, and all tag lines together at most MAX_TAG_WORK of parsing work;
 * - ASCII only;
 * - at most MAX_VARIANT_TAGS of each variant tag (no renditions: no EXT-X-MEDIA, so no subtitle playlist; a text
 *   subtitle comes as one separate file the engine adds itself, and a picture subtitle is burned in), MAX_MAP_TAGS maps and
 *   MAX_DISCONTINUITIES discontinuities, header tags once each, and no value on a tag that takes none;
 * - at most MAX_SEGMENTS segments, each duration (read as Shaka reads it) from 0 to MAX_SEGMENT_DURATION_MS, and at
 *   most one under MIN_SEGMENT_DURATION_MS;
 * - on demand only: a media playlist (one with segments) has EXT-X-ENDLIST, and no playlist is of type EVENT,
 *   so Shaka never refreshes it.
 * Answers the playlist's lines, so that they are not decoded again, or null when it is refused.
 */
export function checkedLines(data: ArrayBuffer): string[] | null {
  // The fetch caps a playlist too; this holds whatever the fetch did.
  if (data.byteLength > MAX_PLAYLIST_BYTES) return null;
  const bytes = new Uint8Array(data);
  let text: string;
  try {
    text = new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
  // Only ASCII, as Jellyfin's playlists are: a non-ASCII character in a URI grows ninefold when Shaka resolves and
  // re-encodes it, and ASCII keeps the decoded text no bigger than the bytes. Read from the lengths, not by a regex over
  // the text, which cost hundreds of ms on the stick (#485): only ASCII decodes to one unit a byte, apart from an invalid
  // byte, which decodes to U+FFFD. A byte order mark the decoder drops is three bytes and no unit.
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  if (text.length !== bytes.length - (bom ? 3 : 0) || text.includes("\ufffd")) {
    return null;
  }
  // An over-long playlist is refused before it is split.
  let lines = 1;
  for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) {
    if (++lines > MAX_PLAYLIST_LINES) return null;
  }
  const returns = text.includes("\r");
  if (returns) {
    for (let i = text.indexOf("\r"); i !== -1; i = text.indexOf("\r", i + 1)) {
      if (text[i + 1] !== "\n" && ++lines > MAX_PLAYLIST_LINES) return null;
    }
  }
  let segments = 0;
  let work = 0;
  let ended = false;
  let maps = 0;
  let discontinuities = 0;
  let shortSegments = 0;
  const seenOnce = new Set<string>();
  const variantTags = new Map<string, number>();
  const unix = returns ? text.replace(/\r\n|\r/g, "\n") : text;
  const all = unix.split("\n");
  for (const line of all) {
    if (line.length > MAX_LINE) return null;
    if (!line.startsWith("#EXT")) continue;
    work += line.length * line.length;
    if (work > MAX_TAG_WORK) return null;
    const colon = line.indexOf(":");
    const tag = colon === -1 ? line : line.slice(0, colon);
    if (!ALLOWED_TAGS.has(tag)) return null;
    if (BARE_TAGS.has(tag) && line !== tag) return null;
    if (ONCE_TAGS.has(tag)) {
      if (seenOnce.has(tag)) return null;
      seenOnce.add(tag);
    }
    if (tag === "#EXT-X-MAP" && ++maps > MAX_MAP_TAGS) return null;
    if (
      tag === "#EXT-X-DISCONTINUITY" &&
      ++discontinuities > MAX_DISCONTINUITIES
    ) {
      return null;
    }
    if (VARIANT_TAGS.has(tag)) {
      const count = (variantTags.get(tag) ?? 0) + 1;
      if (count > MAX_VARIANT_TAGS) return null;
      variantTags.set(tag, count);
    } else if (tag === "#EXT-X-PLAYLIST-TYPE") {
      if (line.slice(colon + 1) !== "VOD") return null;
    } else if (tag === "#EXT-X-ENDLIST") {
      ended = true;
    } else if (tag === "#EXTINF") {
      const match = EXTINF.exec(line);
      if (match === null) return null;
      if (++segments > MAX_SEGMENTS) return null;
      const ms = Number(match[1]) * 1000;
      if (!Number.isFinite(ms) || ms < 0 || ms > MAX_SEGMENT_DURATION_MS) {
        return null;
      }
      if (ms < MIN_SEGMENT_DURATION_MS && ++shortSegments > 1) return null;
    }
  }
  return segments === 0 || ended ? all : null;
}

/** The start of the short name a segment is given: then its playlist's number and its place in it. */
const SHORT_SEGMENT = "sbseg-";

/** A path that means the same as "the playlist's folder, then this": relative, with no scheme and no "." folders. */
const PLAIN_PATH = /^(?![/.])(?!.*\/\.)[\w\-./]+$/;

const EXTENSION = /\.[A-Za-z0-9]{1,5}$/;

/**
 * A media playlist with each plain relative segment address swapped for a short name, keeping its extension; `names`
 * maps the address Shaka will ask for to the full one. Jellyfin repeats a query of about 500 characters on every segment, so a long film's
 * playlist is megabytes that Shaka decodes, splits and parses on the JS thread (seconds on the stick, #485). Null when
 * there is nothing to shorten.
 */
function shortenSegments(
  lines: readonly string[],
  playlistUri: string,
  playlist: number,
  names: Map<string, string>,
): ArrayBuffer | null {
  const path = playlistUri.split(/[?#]/, 1)[0];
  const folder = path.slice(0, path.lastIndexOf("/") + 1);
  const short = lines.slice();
  let changed = false;
  let isSegment = false;
  let segment = 0;
  for (let i = 0; i < short.length; i++) {
    const line = short[i];
    if (line.startsWith("#")) {
      // Only the address after an EXTINF is a segment: a master playlist's variant stays as it is.
      if (line.startsWith("#EXTINF:")) isSegment = true;
    } else if (line !== "") {
      // The query is not read: it is the long part.
      const query = line.indexOf("?");
      const relative = query === -1 ? line : line.slice(0, query);
      if (isSegment && PLAIN_PATH.test(relative) && !line.includes("#")) {
        const extension = EXTENSION.exec(relative)?.[0] ?? "";
        const name = `${SHORT_SEGMENT}${playlist}-${segment++}${extension}`;
        names.set(folder + name, folder + line);
        short[i] = name;
        changed = true;
      }
      isSegment = false;
    }
  }
  if (!changed) return null;
  return new TextEncoder().encode(short.join("\n")).buffer as ArrayBuffer;
}

/** Whether Shaka asks for part of a resource. The app's fetch cannot send a range, so such a request is refused. */
function asksForRange(request: ShakaRequestLike): boolean {
  const headers = request.headers ?? {};
  return Object.keys(headers).some((name) => name.toLowerCase() === "range");
}

/** What the plugin resolves with: Shaka's `shaka.extern.Response` shape. */
export interface ShakaResponseLike {
  readonly uri: string;
  readonly originalUri: string;
  readonly data: ArrayBuffer;
  readonly status: number;
  readonly headers: Record<string, string>;
  readonly fromCache: boolean;
  readonly originalRequest: ShakaRequestLike;
}

/** Shaka's `shaka.util.AbortableOperation`, as far as the plugin builds one. */
export interface AbortableLike<T> {
  readonly promise: Promise<T>;
  abort(): Promise<void>;
}

/** What a failure is, in Shaka's terms. */
export type ShakaFailure =
  /** Answered, but not 2xx. `status` is the HTTP status. */
  | { readonly kind: "status"; readonly status: number }
  /** No answer: no connection, timeout, a body that could not be read. */
  | { readonly kind: "network" }
  /**
   * Refused: another origin, not http(s), a byte range, a URI over MAX_REQUEST_URI or a request type other than a
   * playlist or segment (all before sending), or a playlist past the limits.
   */
  | { readonly kind: "refused" }
  /** The operation was aborted. */
  | { readonly kind: "aborted" };

export interface ShakaFetchDeps {
  /** How to fetch. Only `headers` below are sent; nothing from Shaka's request headers. */
  readonly fetch: StreamFetch;
  readonly headers: Readonly<Record<string, string>>;
  /** The playlist URL Shaka is loading; its origin is the only one requests may go to. */
  readonly playlistUrl: string;
  /** The tune's subtitle URL, if it has one: a segment request for exactly it is fetched as a subtitle (#88). */
  readonly subtitleUrl?: string;
  /** Builds Shaka's AbortableOperation (production: `new shaka.util.AbortableOperation(promise, onAbort)`). */
  readonly operation: <T>(
    promise: Promise<T>,
    onAbort: () => Promise<void>,
  ) => AbortableLike<T>;
  /** Builds the error the promise rejects with (production: a `shaka.util.Error`). Must carry no URL. */
  readonly error: (failure: ShakaFailure) => Error;
}

// A Jellyfin subtitle file's path ends in `Stream.vtt` (HlsUrls.subtitle).
const SUBTITLE_FILE = /\/stream\.vtt$/i;

/**
 * Whether a segment request is for a subtitle file, so it gets the subtitle cap: the tune's subtitle URL exactly, or,
 * failing closed if Shaka ever passes it on changed (case, encoding, a query), any request for a `Stream.vtt` path.
 */
function isSubtitleRequest(
  uri: string,
  subtitleUrl: string | undefined,
): boolean {
  if (uri === subtitleUrl) return true;
  const path = uri.split(/[?#]/, 1)[0];
  let decoded = path;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    // A path that does not decode is matched as it is.
  }
  return SUBTITLE_FILE.test(path) || SUBTITLE_FILE.test(decoded);
}

/** Shaka's scheme plugin signature, first three parameters (the rest are ignored). */
export type ShakaSchemePlugin = (
  uri: string,
  request: ShakaRequestLike,
  requestType?: number,
) => AbortableLike<ShakaResponseLike>;

/** An absolute http(s) URL's `scheme://authority`, and nothing after it. */
const HTTP_ORIGIN = /^(https?:\/\/[^/?#]*)/i;

/** `scheme://authority` of an absolute http(s) URL, lower-cased, or null for anything else. */
export function httpOrigin(url: string): string | null {
  const match = HTTP_ORIGIN.exec(url);
  return match === null ? null : match[1].toLowerCase();
}

/** Nothing was sent for a refused request, so there is nothing to drop. */
function nothingToDrop(): Promise<void> {
  return Promise.resolve();
}

export function makeShakaFetch(deps: ShakaFetchDeps): ShakaSchemePlugin {
  // Worked out once, at registration: a playlist URL that is not an absolute http(s) URL can never match a request, so
  // every call is refused.
  const allowed = httpOrigin(deps.playlistUrl);

  const refuse = (): AbortableLike<ShakaResponseLike> =>
    deps.operation<ShakaResponseLike>(
      Promise.reject(deps.error({ kind: "refused" })),
      nothingToDrop,
    );

  // Short segment addresses back to the ones the server wrote (see shortenSegments). Each tune makes its own plugin,
  // so this goes with the tune. A playlist loaded again keeps its number and so writes over its own entries.
  const names = new Map<string, string>();
  const playlists = new Map<string, number>();

  return (uri, request, requestType) => {
    if (allowed === null || httpOrigin(uri) !== allowed) return refuse();
    if (uri.length > MAX_REQUEST_URI) return refuse();
    // A byte range would be fetched as the whole resource, again and again: refused rather than amplified.
    if (asksForRange(request)) return refuse();
    // Only playlists and segments: keys, licences, content steering and the rest are nothing this app asks for.
    if (requestType !== MANIFEST_REQUEST && requestType !== SEGMENT_REQUEST) {
      return refuse();
    }

    // Shaka's HEAD only guesses a type from headers this fetch does not hand back: answered empty, nothing sent.
    if (request.method === "HEAD") {
      return deps.operation<ShakaResponseLike>(
        Promise.resolve({
          uri,
          originalUri: uri,
          data: new ArrayBuffer(0),
          status: 200,
          headers: {},
          fromCache: false,
          originalRequest: request,
        }),
        nothingToDrop,
      );
    }

    // What is fetched. Shaka keeps hearing the address it asked for.
    let target = uri;
    if (requestType === SEGMENT_REQUEST) {
      target = names.get(uri) ?? uri;
      if (target.length > MAX_REQUEST_URI) return refuse();
    }

    // Per call: aborting one request must not touch another.
    let aborted = false;
    const cancel = new AbortController();
    // Settles the call the moment it is aborted. The fetch may take 30 s to give up (a transcode that has not started
    // answers its first playlist late) and Shaka's teardown waits on the call, so a flag alone left the next tune behind it (#484).
    let cut: () => void = () => undefined;
    const cutOff = new Promise<never>((_, reject) => {
      cut = () => reject(deps.error({ kind: "aborted" }));
    });

    const work = (async (): Promise<ShakaResponseLike> => {
      let response: StreamResponse;
      try {
        // Exactly the app's headers, never Shaka's; a playlist and the subtitle file are marked so the fetch caps them.
        response = await deps.fetch(target, {
          headers: deps.headers,
          signal: cancel.signal,
          playlist: requestType === MANIFEST_REQUEST,
          subtitle:
            requestType === SEGMENT_REQUEST &&
            isSubtitleRequest(target, deps.subtitleUrl),
        });
      } catch {
        // The platform's message could hold the URL. A request that failed after an abort was aborted, not lost.
        throw deps.error(aborted ? { kind: "aborted" } : { kind: "network" });
      }
      // Aborted while the request was out: the answer is dropped unread.
      if (aborted) throw deps.error({ kind: "aborted" });
      if (!response.ok) {
        throw deps.error({ kind: "status", status: response.status });
      }

      let data: ArrayBuffer;
      try {
        data = await response.arrayBuffer();
      } catch {
        throw deps.error(aborted ? { kind: "aborted" } : { kind: "network" });
      }
      if (aborted) throw deps.error({ kind: "aborted" });
      if (requestType === MANIFEST_REQUEST) {
        const began = Date.now();
        const lines = checkedLines(data);
        // Debug builds only (#485): what the app's own check costs, for a stick run to compare with `play:shakaload`.
        if (__DEV__) trace("play:prescan", undefined, Date.now() - began);
        if (lines === null) throw deps.error({ kind: "refused" });
        const playlist = playlists.get(uri) ?? playlists.size;
        playlists.set(uri, playlist);
        data = shortenSegments(lines, uri, playlist, names) ?? data;
        // Shaka parses the playlist as soon as it is handed over: a turn in between keeps the check above and that parse
        // from holding the JS thread as one stretch, so keys and timers get in (#485).
        await yieldNow();
      }

      return {
        uri,
        originalUri: uri,
        data,
        status: response.status,
        headers: {},
        fromCache: false,
        originalRequest: request,
      };
    })();

    return deps.operation(Promise.race([work, cutOff]), async () => {
      aborted = true;
      cancel.abort();
      cut();
    });
  };
}
