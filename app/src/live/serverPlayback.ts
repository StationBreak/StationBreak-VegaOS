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
import { HlsUrls, MAX_BODY_BYTES } from "@stationbreak/jellyfin";
import type { FeederFetch, FeederResponse } from "./player/hlsFeeder";
import type { PlaybackSource, PlaybackTarget } from "./playbackSource";
import { VEGA_CAPABILITIES } from "./vegaCapabilities";

// Playback from the signed-in Jellyfin server: asks it for the item's playback info, builds the HLS master URL from ids
// and the session's own address, and gives the feeder a `fetch` that goes through the Jellyfin client's authorised bytes
// call. The token stays inside the client: this file never reads, holds or builds one, and the target it returns has no
// header. The client refuses any URL off the session's origin, any redirect and any answer past its size cap.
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
    maxBytes?: number,
  ): Promise<ServerResult<Uint8Array>>;
}

export interface ServerPlaybackOptions {
  /**
   * Ask the server for a stream with no audio (the Vega Virtual Device has no audio sink, so an audio track in the
   * media source would not play). The wiring sets it for debug builds only, as `VIRTUAL_DEVICE_VIDEO_ONLY`. UNVERIFIED:
   * see `HlsUnverified.unverifiedNoAudio`.
   */
  readonly videoOnly: boolean;
}

/**
 * The type the media source buffer is opened with. UNVERIFIED GUESSES: H.264 High 4.1 and (with audio) AAC-LC. The media
 * source wants the codecs of the segments the server really sends, which no fixture in the repo shows; the spike's
 * clip was Main 3.0 (`avc1.4d401e`). If the server's init segment differs and the player refuses the buffer, the card
 * "This channel can't be played right now." shows; the fix is to read the codec from the init segment's `avcC`.
 */
export const SERVER_TYPE_VIDEO_ONLY = 'video/mp4; codecs="avc1.640029"';
export const SERVER_TYPE_WITH_AUDIO =
  'video/mp4; codecs="avc1.640029,mp4a.40.2"';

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

  /**
   * `currentSession` is asked for the session at every call, so a sign-out is seen at once: a fetch after it gets nothing
   * and fails.
   */
  constructor(
    private readonly media: ServerMedia,
    private readonly currentSession: () => Session | null,
    private readonly options: ServerPlaybackOptions,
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
      playbackRequest(VEGA_CAPABILITIES, 0n, null, null, false),
    );
    if (info.kind !== "ok") return { kind: "none", reason: "noStream" };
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
    ).hls(source, null, null, VEGA_CAPABILITIES, false, {
      // The media source takes fragmented MP4 (measured in the spike); TS in the media source is not.
      unverifiedFragmentedMp4: true,
      unverifiedNoAudio: this.options.videoOnly,
    });
    return {
      kind: "hlsMse",
      playlistUrl,
      headers: {},
      fetch: this.fetchFor(),
      sourceBufferType: this.options.videoOnly
        ? SERVER_TYPE_VIDEO_ONLY
        : SERVER_TYPE_WITH_AUDIO,
      startOffsetMs: Math.max(0, offsetMs),
      videoOnly: this.options.videoOnly,
    };
  }

  release(): void {
    this.stopPrevious();
  }

  /** Tells the server to stop the transcode of the last stream, once and without waiting. The answer is ignored. */
  private stopPrevious(): void {
    const last = this.lastEncoding;
    this.lastEncoding = null;
    if (last === null) return;
    try {
      this.media.stopEncoding(last.session, last.playSession).catch(() => {
        // Best effort: the server also reaps an idle transcode.
      });
    } catch {
      // Same.
    }
  }

  private fetchFor(): FeederFetch {
    return async (url): Promise<FeederResponse> => {
      const session = this.currentSession();
      if (session === null) throw new NoAnswer();
      const playlist = isPlaylist(url);
      let answer: ServerResult<Uint8Array>;
      try {
        answer = await this.media.authorizedBytes(
          session,
          url,
          playlist ? MAX_BODY_BYTES : undefined,
        );
      } catch {
        throw new NoAnswer();
      }
      if (answer.kind === "failure") {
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
