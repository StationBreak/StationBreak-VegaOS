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

import type { StreamFetch, StreamResponse } from "../streamFetch";

/** The part of Shaka's request the plugin reads. */
export interface ShakaRequestLike {
  readonly uris: readonly string[];
  /** Shaka's own request headers: never sent, only looked at for a byte range (see below). */
  readonly headers?: Readonly<Record<string, string>>;
}

/** Shaka's `shaka.net.NetworkingEngine.RequestType.MANIFEST`: a playlist (HLS master and media playlists alike). */
export const MANIFEST_REQUEST = 0;

/** The longest segment a playlist may name (a server's target duration is a few seconds; this is generous). */
export const MAX_SEGMENT_DURATION_MS = 60_000;
/** The most segments in one playlist: 20 000 of 3 s is over 16 hours. A longer list is not one this app plays. */
export const MAX_SEGMENTS = 20_000;
/** The most lines a playlist may have: a few per segment (#EXTINF, the URI, an odd tag) and a header. */
export const MAX_PLAYLIST_LINES = 4 * MAX_SEGMENTS + 64;

/** The most of each variant or rendition tag a master playlist may have. Jellyfin's has one variant. */
export const MAX_VARIANT_TAGS = 16;

/** Tags Shaka multiplies (every audio rendition by every variant), so their count is bounded. */
const VARIANT_TAGS = [
  "#EXT-X-STREAM-INF",
  "#EXT-X-MEDIA",
  "#EXT-X-I-FRAME-STREAM-INF",
  "#EXT-X-IMAGE-STREAM-INF",
] as const;

/** Exactly what Shaka reads as a segment's duration: the tag's value up to the first "," or "=", untrimmed. */
const EXTINF = /^#EXTINF:([^,=]*)/;

/**
 * Whether a playlist is within what this app plays: at most MAX_PLAYLIST_LINES lines and MAX_SEGMENTS segments, each
 * segment's duration a number from 0 to MAX_SEGMENT_DURATION_MS (read as Shaka reads it), at most MAX_VARIANT_TAGS of
 * each variant or rendition tag, and no variable definitions. Shaka itself bounds none of these, and a playlist of
 * hundreds of thousands of tiny entries (8 MiB of them fit under the client's cap) would exhaust a 1 GB device.
 */
export function playlistWithinLimits(data: ArrayBuffer): boolean {
  const bytes = new Uint8Array(data);
  // Lines as Shaka's HLS parser sees them: it turns "\r\n" and a lone "\r" into "\n" before it splits. Counted on the
  // bytes first, so an over-long playlist is refused before it is decoded or split.
  let lines = 1;
  for (let i = 0; i < bytes.length; i++) {
    const lf = bytes[i] === 10;
    const loneCr = bytes[i] === 13 && bytes[i + 1] !== 10;
    if ((lf || loneCr) && ++lines > MAX_PLAYLIST_LINES) return false;
  }
  let text: string;
  try {
    text = new TextDecoder().decode(bytes);
  } catch {
    return false;
  }
  let segments = 0;
  const variantTags = new Map<string, number>();
  for (const line of text.replace(/\r\n|\r/g, "\n").split("\n")) {
    // Variable substitution can turn one short line into gigabytes (each reference is replaced in turn). Jellyfin never
    // defines variables, so any mention of the tag is refused, in any case.
    if (line.toUpperCase().includes("EXT-X-DEFINE")) return false;
    for (const tag of VARIANT_TAGS) {
      if (!line.startsWith(`${tag}:`) && line !== tag) continue;
      const count = (variantTags.get(tag) ?? 0) + 1;
      if (count > MAX_VARIANT_TAGS) return false;
      variantTags.set(tag, count);
    }
    if (!line.startsWith("#EXTINF")) continue;
    // Lines are not trimmed, as Shaka does not trim them; an EXTINF without its colon has no duration to check.
    const match = EXTINF.exec(line);
    if (match === null) return false;
    if (++segments > MAX_SEGMENTS) return false;
    const ms = Number(match[1]) * 1000;
    if (!Number.isFinite(ms) || ms < 0 || ms > MAX_SEGMENT_DURATION_MS) {
      return false;
    }
  }
  return true;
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
  /** Refused: another origin, not http(s) or a byte range (before sending), or a playlist past the limits. */
  | { readonly kind: "refused" }
  /** The operation was aborted. */
  | { readonly kind: "aborted" };

export interface ShakaFetchDeps {
  /** How to fetch. Only `headers` below are sent; nothing from Shaka's request headers. */
  readonly fetch: StreamFetch;
  readonly headers: Readonly<Record<string, string>>;
  /** The playlist URL Shaka is loading; its origin is the only one requests may go to. */
  readonly playlistUrl: string;
  /** Builds Shaka's AbortableOperation (production: `new shaka.util.AbortableOperation(promise, onAbort)`). */
  readonly operation: <T>(
    promise: Promise<T>,
    onAbort: () => Promise<void>,
  ) => AbortableLike<T>;
  /** Builds the error the promise rejects with (production: a `shaka.util.Error`). Must carry no URL. */
  readonly error: (failure: ShakaFailure) => Error;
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

  return (uri, request, requestType) => {
    if (allowed === null || httpOrigin(uri) !== allowed) return refuse();
    // A byte range would be fetched as the whole resource, again and again: refused rather than amplified.
    if (asksForRange(request)) return refuse();

    // Per call: aborting one request must not touch another.
    let aborted = false;

    const promise = (async (): Promise<ShakaResponseLike> => {
      let response: StreamResponse;
      try {
        // Exactly the app's headers, never Shaka's, and never `initSegment`: Shaka's own fetch decides what to ask for.
        response = await deps.fetch(uri, { headers: deps.headers });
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
      if (requestType === MANIFEST_REQUEST && !playlistWithinLimits(data)) {
        throw deps.error({ kind: "refused" });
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

    return deps.operation(promise, async () => {
      aborted = true;
    });
  };
}
