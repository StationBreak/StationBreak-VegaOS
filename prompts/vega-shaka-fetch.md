Create ONLY two NEW files: app/src/live/player/shakaFetch.ts and app/src/live/player/shakaFetch.test.ts. Do not edit
any other file. Style: TypeScript strict, no `any`, 2 spaces, double quotes, trailing commas, plain-English comments,
like app/src/live/player/hlsFeeder.ts. No console calls and no trace() calls.

Why (issues #124, #127): the app is moving from its own HLS feeder to Shaka Player, Amazon's documented player for HLS on
Vega. Shaka fetches playlists and segments through "scheme plugins". This file makes the scheme plugin the app registers
for "http" and "https", so Shaka fetches through the same `FeederFetch` the feeder used (for a signed-in server stream
that fetch carries the token inside the Jellyfin client; the app never holds it), with the same rule: nothing is ever
sent to any origin but the playlist's.

This file must NOT import Shaka (Jest cannot load it). The Shaka pieces it needs are passed in.

## API (export exactly these)

```ts
import type { FeederFetch } from "./hlsFeeder";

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
  readonly fetch: FeederFetch;
  readonly headers: Readonly<Record<string, string>>;
  /** The playlist URL Shaka is loading; its origin is the only one requests may go to. */
  readonly playlistUrl: string;
  /** Builds Shaka's AbortableOperation (production: `new shaka.util.AbortableOperation(promise, onAbort)`). */
  readonly operation: <T>(promise: Promise<T>, onAbort: () => Promise<void>) => AbortableLike<T>;
  /** Builds the error the promise rejects with (production: a `shaka.util.Error`). Must carry no URL. */
  readonly error: (failure: ShakaFailure) => Error;
}

/** Shaka's scheme plugin signature, first two parameters (the rest are ignored). */
export type ShakaSchemePlugin = (
  uri: string,
  request: ShakaRequestLike,
) => AbortableLike<ShakaResponseLike>;

export function makeShakaFetch(deps: ShakaFetchDeps): ShakaSchemePlugin;

/** `scheme://authority` of an absolute http(s) URL, lower-cased, or null for anything else. */
export function httpOrigin(url: string): string | null;
```

## Behaviour of the plugin returned by makeShakaFetch

1. `httpOrigin(url)`: matches `^(https?://[^/?#]*)` case-insensitively and returns it lower-cased; null when it does not
   match (relative URLs, other schemes, `blob:`, `data:`).
2. Compute the allowed origin once, in `makeShakaFetch`, as `httpOrigin(deps.playlistUrl)`. If it is null, every call is
   refused.
3. On a call with `uri`: if `httpOrigin(uri)` is null or differs from the allowed origin, do NOT call `deps.fetch`;
   return `deps.operation(Promise.reject(deps.error({ kind: "refused" })), async () => {})`.
4. Otherwise call `deps.fetch(uri, { headers: deps.headers })` (exactly that object shape; no `initSegment`, never
   Shaka's own request headers). Then:
   - if `fetch` throws or rejects: reject with `deps.error({ kind: "network" })` (never the thrown error: its message
     could hold the URL);
   - if `response.ok` is false: reject with `deps.error({ kind: "status", status: response.status })`;
   - otherwise read `response.arrayBuffer()`; if that throws or rejects: reject with `deps.error({ kind: "network" })`;
   - resolve with `{ uri, originalUri: uri, data, status: response.status, headers: {}, fromCache: false,
     originalRequest: request }`.
5. Abort: the `onAbort` passed to `deps.operation` sets a per-call `aborted` flag and resolves. After any await (the
   fetch, the body), if `aborted` is true, reject with `deps.error({ kind: "aborted" })` and do not read the body.
   `FeederFetch` cannot cancel the request itself; the answer is just dropped.
6. Each call has its own flag; one call's abort does not affect another.

## Tests (shakaFetch.test.ts, Jest, fakes only)

Use a fake `operation` that returns `{ promise, abort: onAbort }` and a fake `error` that returns
`Object.assign(new Error("fixed"), { failure })` so tests can read `failure`. A fake fetch records its calls.

- `httpOrigin`: "https://a.example:8096/x?y" -> "https://a.example:8096"; "HTTP://A.Example/p" -> "http://a.example";
  null for "/relative", "blob:abc", "data:x", "ftp://a.example/x", "".
- same origin: fetch called once with (uri, { headers }) where headers is the deps object; resolves with the body,
  status 200, `headers` {}, `uri` and `originalUri` the uri, `fromCache` false, `originalRequest` the request object.
- another origin (other host, other port, other scheme): fetch NOT called; rejects with failure { kind: "refused" }.
- a playlist URL that is not http(s): every call refused, fetch never called.
- relative uri: refused.
- fetch rejects with an Error whose message contains the URL: rejects with { kind: "network" }, and the rejection's
  message does not contain the URL.
- response not ok (404): rejects with { kind: "status", status: 404 }; `arrayBuffer` not called.
- arrayBuffer rejects: { kind: "network" }.
- abort before the fetch resolves: rejects with { kind: "aborted" } and `arrayBuffer` is never called.
- abort on one call does not affect a second call made from the same plugin.
- headers from Shaka's request are never sent: pass a request object that also has a `headers` property
  (cast through `unknown`) and check the fetch got only the deps headers.

Run nothing; just write the two files.
