// How a tune's playlist and segments are fetched. Each playback source supplies one (a signed-in server stream's
// carries the session's token inside the Jellyfin client, so the app never holds it; the debug test stream uses the
// platform's `fetch`), and Shaka fetches through it (player/shakaFetch.ts), to the playlist's origin only.

/** An answer, as far as playback reads one. */
export interface StreamResponse {
  readonly ok: boolean;
  readonly status: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

/** Fetches `url` with `headers`, which may hold a credential: never log either. */
export type StreamFetch = (
  url: string,
  init: { readonly headers: Readonly<Record<string, string>> },
) => Promise<StreamResponse>;
