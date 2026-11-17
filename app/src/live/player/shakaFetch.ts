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
  /** Refused before sending: another origin, or not http(s). */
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

/** Shaka's scheme plugin signature, first two parameters (the rest are ignored). */
export type ShakaSchemePlugin = (
  uri: string,
  request: ShakaRequestLike,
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

  return (uri, request) => {
    if (allowed === null || httpOrigin(uri) !== allowed) return refuse();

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
