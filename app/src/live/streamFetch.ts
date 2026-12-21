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
  init: {
    readonly headers: Readonly<Record<string, string>>;
    /** Cuts the request when the tune is given up (#484): a transcode's slow first answer must not outlive the tune. */
    readonly signal?: AbortSignal;
    /** A playlist, which the fetch caps at MAX_PLAYLIST_BYTES; anything else is a segment. */
    readonly playlist?: boolean;
    /** The tune's subtitle file (#88), which the fetch caps at MAX_SUBTITLE_BYTES. */
    readonly subtitle?: boolean;
  },
) => Promise<StreamResponse>;

/**
 * The most of one HLS playlist read (8 MiB). Jellyfin's media playlist lists every segment of the whole item, each URL
 * with its full query string: measured 1,404,322 bytes for an 84-minute film (about 830 bytes a segment), over the
 * 1 MiB JSON body cap. 8 MiB holds an item of more than 8 hours at that rate.
 */
export const MAX_PLAYLIST_BYTES = 8 * 1024 * 1024;

/**
 * The most of one subtitle file read (1 MiB). Shaka parses it on the JavaScript thread and the platform keeps every cue,
 * so it gets far less room than a segment; a whole film's WebVTT is typically under 200 KiB.
 */
export const MAX_SUBTITLE_BYTES = 1024 * 1024;
