import {
  itemId,
  playbackRequest,
  type ItemId,
  type MediaServer,
  type MediaServerError,
  type PlaySessionId,
  type ServerResult,
  type Session,
} from "@stationbreak/core";
import { HlsUrls, TOO_LARGE_CAUSE } from "@stationbreak/jellyfin";
import type { FeederFetch, FeederResponse } from "./player/hlsFeeder";
import type { PlaybackSource, PlaybackTarget } from "./playbackSource";
import { sourceBufferChoiceFor } from "./initSegment";
import { VEGA_CAPABILITIES } from "./vegaCapabilities";
import { trace } from "../debugTrace";

// The server re-encodes the video rather than copying it into fragmented MP4. On a Fire TV stick (Vega OS 2.0) a copied
// stream decoded garbled and failed with MEDIA_ERR_DECODE (code 3) half a second after the first segment; fragmented MP4
// was only ever measured with a forced transcode (docs in packages/jellyfin/src/hlsUrls.ts). UNDER TEST on the stick.
const FORCE_TRANSCODE = true;

// DIAGNOSTIC (UNDER TEST on the stick): the server re-encodes the audio to AAC instead of copying it. With the video
// re-encoded and the source's AAC copied, the stick still failed with MEDIA_ERR_DECODE 0.7 s after the first segment
// (synthetic test media: AAC looped with -c copy, whose timestamps may be discontinuous). Not the reference's request.
const FORCE_AUDIO_TRANSCODE = true;

// DIAGNOSTIC (UNDER TEST on the stick): play every item from its start (0 s) instead of the schedule's offset, to tell
// whether a large first timestamp (~1096 s) is what the stick's media source fails on. Not the reference's behaviour.
const DIAG_START_AT_ZERO = true;

// DIAGNOSTIC (UNDER TEST on the stick): MPEG-TS segments in one SourceBuffer instead of fragmented MP4. On the stick a
// video-only fMP4 stream plays, but every stream with audio and video muxed in one fMP4 SourceBuffer failed
// (MEDIA_ERR_DECODE, or a stall at readyState 1), with the AAC copied or re-encoded. Amazon's Vega media player docs
// list MPEG2TS segments as supported for HLS in MSE mode, and a developer report says muxed TS plays in one buffer.
const DIAG_TS_SEGMENTS = true;
// The buffer type for TS segments, which carry no init segment to read it from: H.264 up to High 4.1 (the URL's
// h264-level ceiling) and AAC-LC (the server transcodes AAC-LC).
const TS_SOURCE_BUFFER_TYPE = 'video/mp2t; codecs="avc1.640029,mp4a.40.2"';

// Playback from the signed-in Jellyfin server: asks it for the item's playback info, builds the HLS master URL from ids
// and the session's own address, and gives the feeder a `fetch` that goes through the Jellyfin client's authorised bytes
// call. The token stays inside the client: this file never reads, holds or builds one, and the target it returns has no
// header. The client refuses any URL off the session's origin or off the item's own video path, strips any `api_key`
// from a URL, and refuses any answer past its size cap.
//
// The session is bound when a stream is described: a fetch made after the signed-in session is no longer that exact
// session (sign-out, a new sign-in) sends nothing, and the transcode is not asked to stop with a session that is gone.
//
// Privacy: nothing the server says (a URL, a title, an error text) is logged or put in an error; every failure here is a
// fixed `none` reason or a thrown fixed error for the feeder to turn into fixed text.

/** The slice of the Jellyfin media server this source uses. `JellyfinMediaServer` is one. */
export interface ServerMedia {
  playbackInfo: MediaServer["playbackInfo"];
  stopEncoding: MediaServer["stopEncoding"];
  authorizedBytes(
    session: Session,
    url: string,
    options: { readonly item: ItemId; readonly maxBytes?: number },
  ): Promise<ServerResult<Uint8Array>>;
}

export interface ServerPlaybackOptions {
  /**
   * Called (at most once) when the server says the session has expired, while describing a stream or fetching one. The
   * wiring signs out through the session service, as it does for an expired session during a load.
   */
  readonly onSessionExpired?: () => void;
}

/** The most bytes an init segment may be: measured ones are 857 to about 1,400 bytes; 1 MiB is plenty. */
export const MAX_INIT_SEGMENT_BYTES = 1024 * 1024;

/**
 * The most of one HLS playlist read (8 MiB). Jellyfin's media playlist lists every segment of the whole item, each URL
 * with its full query string: measured 1,404,322 bytes for an 84-minute film (about 830 bytes a segment), over the
 * 1 MiB JSON body cap. 8 MiB holds an item of more than 8 hours at that rate; the feeder's own MAX_SEGMENTS still
 * applies when it is parsed.
 */
export const MAX_PLAYLIST_BYTES = 8 * 1024 * 1024;

const NOT_OK_STATUS: ReadonlyMap<MediaServerError["kind"], number> = new Map([
  ["NotFound", 404],
  ["SessionExpired", 401],
  ["HttpForbidden", 403],
  ["HttpUnauthorized", 401],
]);

/** The playlist's bytes as text. A playlist is ASCII (URIs and tags), so each byte is one character; never used for a segment. */
function playlistText(bytes: Uint8Array): string {
  let text = "";
  const STEP = 8192;
  for (let i = 0; i < bytes.length; i += STEP) {
    text += String.fromCharCode(...bytes.subarray(i, i + STEP));
  }
  return text;
}

function bufferOf(bytes: Uint8Array): ArrayBuffer {
  return bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
    ? (bytes.buffer as ArrayBuffer)
    : (bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer);
}

/** Playlists are small and read as text, so they get the small cap; everything else is a segment. */
function isPlaylist(url: string): boolean {
  return url.split("?")[0].toLowerCase().endsWith(".m3u8");
}

/** Thrown for a failure with no HTTP answer in it; the feeder turns any throw into its fixed "could not be reached". */
class NoAnswer extends Error {
  constructor() {
    super("No answer.");
    this.name = "NoAnswer";
  }
}

export class ServerPlaybackSource implements PlaybackSource {
  private lastEncoding: {
    readonly session: Session;
    readonly playSession: PlaySessionId;
  } | null = null;

  private expiredSignalled = false;

  /**
   * `currentSession` is asked for the session at every call, so a sign-out is seen at once: a fetch after it gets nothing
   * and fails.
   */
  constructor(
    private readonly media: ServerMedia,
    private readonly currentSession: () => Session | null,
    private readonly options: ServerPlaybackOptions = {},
  ) {}

  async describe(id: string, offsetMs: number): Promise<PlaybackTarget> {
    const session = this.currentSession();
    if (session === null) return { kind: "none", reason: "noSession" };
    let item: ItemId;
    try {
      item = itemId(id);
    } catch {
      return { kind: "none", reason: "noStream" };
    }
    this.stopPrevious();
    // No start: the playlist covers the whole item and the server rejects a start position on segment requests (ADR-0016),
    // so the feeder begins at the segment that holds the offset.
    const info = await this.media.playbackInfo(
      session,
      item,
      playbackRequest(VEGA_CAPABILITIES, 0n, null, null, FORCE_TRANSCODE),
    );
    if (info.kind !== "ok") {
      if (info.error.kind === "SessionExpired") this.expired();
      return { kind: "none", reason: "noStream" };
    }
    // The answer came back after a sign-out: nothing from it is used.
    if (this.currentSession() !== session) {
      return { kind: "none", reason: "noSession" };
    }
    const { sources, playSessionId } = info.value;
    const source = sources.find((s) => s.supportsTranscoding) ?? sources[0];
    if (source === undefined) return { kind: "none", reason: "noStream" };
    if (playSessionId !== null) {
      this.lastEncoding = { session, playSession: playSessionId };
    }
    const playlistUrl = new HlsUrls(
      session.address,
      info.value.itemId,
      playSessionId,
    ).hls(source, null, null, VEGA_CAPABILITIES, FORCE_TRANSCODE, {
      // The media source takes fragmented MP4 only (spike); the server serves it (measured, Jellyfin 12.4).
      fragmentedMp4: !DIAG_TS_SEGMENTS,
      allowAudioStreamCopy: !FORCE_AUDIO_TRANSCODE,
    });
    return {
      kind: "hlsMse",
      playlistUrl,
      headers: {},
      fetch: this.fetchFor(session, info.value.itemId),
      // The buffer is opened for the tracks the init segment really has (video only, or video and audio).
      sourceBufferType: DIAG_TS_SEGMENTS
        ? TS_SOURCE_BUFFER_TYPE
        : sourceBufferChoiceFor,
      startOffsetMs: DIAG_START_AT_ZERO ? 0 : Math.max(0, offsetMs),
    };
  }

  release(): void {
    this.stopPrevious();
  }

  private expired(): void {
    if (this.expiredSignalled) return;
    this.expiredSignalled = true;
    try {
      this.options.onSessionExpired?.();
    } catch {
      // Signing out is the wiring's; a failure there changes nothing here.
    }
  }

  /**
   * Tells the server to stop the transcode of the last stream, once and without waiting. The answer is ignored. Skipped
   * when the session that started it is no longer the signed-in one: its token is not ours to use any more.
   */
  private stopPrevious(): void {
    const last = this.lastEncoding;
    this.lastEncoding = null;
    if (last === null || this.currentSession() !== last.session) return;
    try {
      this.media.stopEncoding(last.session, last.playSession).catch(() => {
        // Best effort: the server also reaps an idle transcode.
      });
    } catch {
      // Same.
    }
  }

  private fetchFor(bound: Session, item: ItemId): FeederFetch {
    return async (url, init): Promise<FeederResponse> => {
      // Only the session this stream was described for: not a later one, and none after a sign-out.
      if (this.currentSession() !== bound) throw new NoAnswer();
      const playlist = isPlaylist(url);
      let answer: ServerResult<Uint8Array>;
      try {
        answer = await this.media.authorizedBytes(bound, url, {
          item,
          maxBytes: playlist
            ? MAX_PLAYLIST_BYTES
            : init.initSegment === true
              ? MAX_INIT_SEGMENT_BYTES
              : undefined,
        });
      } catch (e) {
        trace(
          "feed:threw",
          e instanceof Error ? e.name.toLowerCase() : typeof e,
        );
        throw new NoAnswer();
      }
      const what = playlist
        ? "playlist"
        : init.initSegment === true
          ? "init"
          : "segment";
      trace(
        `feed:${what}`,
        answer.kind === "failure"
          ? answer.error.causes.includes(TOO_LARGE_CAUSE)
            ? "toolarge"
            : answer.error.kind.toLowerCase()
          : "ok",
        answer.kind === "ok" ? answer.value.byteLength : undefined,
      );
      if (answer.kind === "failure") {
        if (answer.error.kind === "SessionExpired") this.expired();
        const status = NOT_OK_STATUS.get(answer.error.kind);
        if (status === undefined) throw new NoAnswer();
        return {
          ok: false,
          status,
          text: () => Promise.reject(new NoAnswer()),
          arrayBuffer: () => Promise.reject(new NoAnswer()),
        };
      }
      const bytes = answer.value;
      return {
        ok: true,
        status: 200,
        // Only a playlist is ever read as text; a segment is only ever handed on as bytes.
        text: () =>
          playlist
            ? Promise.resolve(playlistText(bytes))
            : Promise.reject(new NoAnswer()),
        arrayBuffer: () => Promise.resolve(bufferOf(bytes)),
      };
    };
  }
}
