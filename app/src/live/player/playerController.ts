import { FeederError, runFeeder, type FeederSink } from "./hlsFeeder";
import type { PlaybackTarget, SourceBufferChoice } from "../playbackSource";
import { trace } from "../../debugTrace";

// An error's class as a trace word ("typeerror"), never its message.
const errorClass = (e: unknown): string =>
  e instanceof Error ? e.name.toLowerCase() : typeof e;

// Owns one player at a time: creates it, points it at a stream through a media source fed by `runFeeder`, and releases
// it on `stop` or when the next `start` replaces it. No React or Vega imports: the platform's player is passed in (see
// `w3cPlatform.ts`), so the ordering that matters (listener before `src`, nothing requested after a stop, a player always
// released) is tested with fakes. Nothing here logs, and no error it reports carries a URL or platform text.

export interface SourceBufferLike {
  appendBuffer(data: ArrayBuffer): void;
  addEventListener(type: "updateend", listener: () => void): void;
  removeEventListener?(type: "updateend", listener: () => void): void;
}

export interface MediaSourceLike {
  readonly readyState: string;
  addEventListener(type: "sourceopen", listener: () => void): void;
  addSourceBuffer(type: string): SourceBufferLike;
  endOfStream(): void;
}

export interface PlayerLike {
  initialize(): Promise<void>;
  deinitialize(): Promise<void>;
  src: string;
  currentTime: number;
  readonly buffered: {
    readonly length: number;
    end(index: number): number;
  };
  play(): unknown;
  pause(): void;
  addEventListener(type: "error" | "playing", listener: () => void): void;
  /** Takes back a listener [addEventListener] was given; optional, as a platform may not offer it (#124). */
  removeEventListener?(type: string, listener: () => void): void;
  /** Hands the player the view's video surface handle; optional, as some platforms make their own surface (#124). */
  setSurfaceHandle?(handle: string): void;
  /** Takes the surface handle back before the player is dropped; optional, paired with [setSurfaceHandle] (#124). */
  clearSurfaceHandle?(handle: string): void;
}

export interface PlayerPlatform<P extends PlayerLike> {
  createPlayer(): P;
  createMediaSource(): MediaSourceLike;
  /** The `blob:` style URL that attaches a media source to a player. */
  createObjectUrl(source: MediaSourceLike): string;
  /**
   * Lets go of a URL made by `createObjectUrl`, so the media source it holds (and its buffers) can be freed (#124).
   * Optional: tests leave it out. Must not throw.
   */
  revokeObjectUrl?(url: string): void;
  /**
   * Hands the platform's media controls (remote transport keys, voice) for `player` to the app (#131). Optional: a
   * platform without them, and the tests, leave it out. Must not throw.
   */
  focusControls?(player: P): void;
}

/**
 * `stream`: the feed failed (network, a missing part, a stream the app cannot play). `player`: the player itself did.
 * `audio`: the stream carries sound and the platform refused it (the buffer for it, or the player once it had it).
 */
export type PlayerErrorKind = "stream" | "player" | "audio";

export interface PlayerControllerDeps<P extends PlayerLike> {
  readonly platform: PlayerPlatform<P>;
  readonly sleep: (ms: number) => Promise<void>;
  /** The player to draw, or null when there is none. Called on the JS thread, in order. */
  readonly onPlayer: (player: P | null) => void;
  readonly onError: (kind: PlayerErrorKind) => void;
  /** Debug: after this long without "playing", trace the player's state once. Unset: no watchdog. */
  readonly watchdogMs?: number;
  readonly onPlaying?: () => void;
  /** Time for the video surface to attach to a new player before it is given a stream (the spike used 1500 ms). */
  readonly attachDelayMs: number;
  /**
   * How long to wait after a player is deinitialised before anything else runs (the next tune's player is made then):
   * time for the platform to finish freeing it (#124). Optional; 0 when absent.
   */
  readonly releaseSettleMs?: number;
  /**
   * Keeps one initialized player across tunes, giving each a fresh media source (#124). Absent/false: as before, every
   * `start` releases the player and makes a new one. `stop` still releases it fully.
   */
  readonly reusePlayer?: boolean;
}

type HlsTarget = Extract<PlaybackTarget, { kind: "hlsMse" }>;

export class PlayerController<P extends PlayerLike> {
  private generation = 0;

  private current: P | null = null;
  // Whether the current player has made its start jump. Until then its position is the new stream's 0, not the media's,
  // and the transport would read a seek's rebuild as being far behind live (#132).
  private placed = false;

  // Whether the current player has finished `initialize()`. Its surface handle is only given after that, as on Vega.
  private initialised = false;

  // The video surface handle the view holds, if it has one, and the handle the current player was last given (#124).
  private surface: string | null = null;

  private attached: string | null = null;

  // The object URL the current player's media source was attached with; revoked when the player is dropped (#124).
  private objectUrl: string | null = null;

  // The current tune's media source, ended before its player is dropped so the pipeline stops cleanly (#124).
  private mediaSource: MediaSourceLike | null = null;

  // Every listener `play` put on the player for the current tune, so `retire` and `release` can take them back (#124).
  private tuneListeners: Array<[string, () => void]> = [];

  private watchdog: ReturnType<typeof setTimeout> | null = null;

  // Starts and stops run one after another, so a player is released before the next one is made.
  private job: Promise<void> = Promise.resolve();

  constructor(private readonly deps: PlayerControllerDeps<P>) {}

  /** Plays `target`, replacing whatever plays now. */
  start(target: HlsTarget): void {
    const run = ++this.generation;
    this.job = this.job
      .then(async () => {
        // With reuse, the player itself is kept and only the tune is let go (#124); otherwise it is released as before.
        // A player still initializing is never kept: it is released, so a second one is never made beside it.
        if (this.deps.reusePlayer === true && this.initialised) this.retire();
        else await this.release();
      })
      .then(() => this.play(run, target));
  }

  /** Stops the feed and releases the player. Resolves when it is released. Safe to call at any time, repeatedly. */
  stop(): Promise<void> {
    this.generation++;
    this.job = this.job.then(() => this.release());
    return this.job;
  }

  /**
   * Records the video surface handle the view made (#124). The current player is given it now if it has finished
   * initializing, or by `play` once it has; it is given once per handle.
   */
  attachSurface(handle: string): void {
    this.surface = handle;
    const player = this.current;
    if (player !== null && this.initialised && this.attached !== handle) {
      this.giveSurface(player, handle);
    }
  }

  /** Takes `handle` back from the current player, if it holds it, and forgets it as the view's surface (#124). */
  detachSurface(handle: string): void {
    const player = this.current;
    if (this.attached === handle && player !== null) {
      try {
        player.clearSurfaceHandle?.(handle);
      } catch {
        // The platform's message is not kept.
      }
      this.attached = null;
    }
    if (this.surface === handle) this.surface = null;
  }

  /** Pauses the current player, if there is one. Errors are ignored: there is nothing to report. */
  pause(): void {
    const player = this.current;
    if (player === null) return;
    try {
      player.pause();
    } catch {
      // Nothing to report.
    }
  }

  /** Plays the current player on, if there is one. Errors are ignored, including a promise the platform rejects. */
  resume(): void {
    const player = this.current;
    if (player === null) return;
    try {
      const played: unknown = player.play();
      if (played instanceof Promise) void played.catch(() => undefined);
    } catch {
      // Nothing to report.
    }
  }

  /** The current player's media position in whole milliseconds, or null when there is no player or it cannot say. */
  positionMs(): number | null {
    const player = this.current;
    if (player === null || !this.placed) return null;
    const seconds = player.currentTime;
    if (!Number.isFinite(seconds)) return null;
    return Math.round(seconds * 1000);
  }

  private giveSurface(player: P, handle: string): void {
    try {
      player.setSurfaceHandle?.(handle);
      this.attached = handle;
    } catch {
      // The platform's message is not kept.
    }
  }

  /** Takes back every listener the current tune put on `player`, so the next tune starts from none (#124). */
  private removeTuneListeners(player: P): void {
    for (const [type, listener] of this.tuneListeners) {
      try {
        player.removeEventListener?.(type, listener);
      } catch {
        // The platform's message is not kept.
      }
    }
    this.tuneListeners = [];
  }

  /**
   * Lets go of one tune's feed, media source, listeners and URL but keeps the initialized player itself (#124): the next
   * `play` reuses it, so the platform stops making (and leaking) a native player for every tune. `stop` still releases
   * the player fully. Does not deinitialize, clear the surface handle, or report the player gone.
   */
  private retire(): void {
    const player = this.current;
    if (player === null) return;
    if (this.watchdog !== null) clearTimeout(this.watchdog);
    this.watchdog = null;
    try {
      player.pause();
    } catch {
      // Already gone: nothing to do.
    }
    this.removeTuneListeners(player);
    // Taken now: the next tune stores its own URL while this one is being let go, exactly as `release` does.
    const url = this.objectUrl;
    this.objectUrl = null;
    if (url !== null) {
      try {
        this.deps.platform.revokeObjectUrl?.(url);
      } catch {
        // Nothing more can be freed from here.
      }
    }
    this.placed = false;
  }

  private async release(): Promise<void> {
    const player = this.current;
    if (player === null) return;
    this.current = null;
    // Taken now: a new tune may store its own URL while this player is still being dropped.
    const url = this.objectUrl;
    this.objectUrl = null;
    const source = this.mediaSource;
    this.mediaSource = null;
    if (this.watchdog !== null) clearTimeout(this.watchdog);
    this.watchdog = null;
    this.removeTuneListeners(player);
    this.deps.onPlayer(null);
    if (this.attached !== null) {
      try {
        player.clearSurfaceHandle?.(this.attached);
      } catch {
        // The platform's message is not kept.
      }
      this.attached = null;
    }
    this.initialised = false;
    try {
      player.pause();
    } catch {
      // Already gone: nothing to do.
    }
    // The stream is told it has ended before the player goes, so the platform's pipeline is not torn down mid-feed.
    if (source !== null && source.readyState === "open") {
      try {
        source.endOfStream();
      } catch {
        // Ended or closed already.
      }
    }
    try {
      await player.deinitialize();
    } catch {
      // The player is being dropped either way; the platform's message is not kept.
    }
    // Without this the URL registry keeps every tune's media source alive, buffers and all (#124).
    if (url !== null) {
      try {
        this.deps.platform.revokeObjectUrl?.(url);
      } catch {
        // Nothing more can be freed from here.
      }
    }
    const settleMs = this.deps.releaseSettleMs ?? 0;
    if (settleMs > 0) await this.deps.sleep(settleMs);
  }

  private async play(run: number, target: HlsTarget): Promise<void> {
    const stale = (): boolean => this.generation !== run;
    if (stale()) return;
    const { platform } = this.deps;
    let player: P;
    const existing = this.current;
    if (existing !== null && this.initialised) {
      // A kept player from a previous tune (#124): reuse it, giving it a fresh media source and feed below.
      player = existing;
    } else {
      player = platform.createPlayer();
      this.current = player;
      this.placed = false;
      this.initialised = false;
      trace("play:create");
      try {
        await player.initialize();
      } catch (e) {
        trace("play:initfailed", errorClass(e));
        if (!stale()) this.deps.onError("player");
        return;
      }
      trace("play:initialized");
      if (stale()) return;
      // The player can take a surface only once it is initialized; give it the view's handle if the view has one (#124).
      this.initialised = true;
      if (this.surface !== null) this.giveSurface(player, this.surface);
      // Only a player still wanted takes the platform's media controls (crew:security on #134).
      try {
        platform.focusControls?.(player);
      } catch {
        // The platform's own controls stay in charge; the app's keys still work.
      }
      this.deps.onPlayer(player);
      await this.deps.sleep(this.deps.attachDelayMs);
      if (stale()) return;
    }

    // Whether the stream the source buffer was opened for carries audio; known once the init segment is in.
    let carriesAudio = false;
    const onPlayerError = (): void => {
      const code = (player as { error?: { code?: unknown } | null }).error
        ?.code;
      trace(
        "play:error",
        carriesAudio ? "with-audio" : "no-audio",
        typeof code === "number" ? code : undefined,
      );
      // UNVERIFIED: that the platform's refusal of a sound track arrives as a player error. It is the only signal there is
      // after the buffer was accepted; an error on a stream with sound is therefore reported as the sound's.
      if (!stale()) this.deps.onError(carriesAudio ? "audio" : "player");
    };
    player.addEventListener("error", onPlayerError);
    this.tuneListeners.push(["error", onPlayerError]);
    // Debug: what the player does after the first segment, and a note if it is still not playing after 10 s.
    // The player type names only the events the controller needs; these debug ones go through a looser view of it.
    const onAny = (type: string, listener: () => void): void => {
      (
        player as unknown as {
          addEventListener(t: string, l: () => void): void;
        }
      ).addEventListener(type, listener);
      this.tuneListeners.push([type, listener]);
    };
    let updates = 0;
    onAny("waiting", () => trace("play:waiting"));
    onAny("ended", () => trace("play:ended"));
    onAny("timeupdate", () => {
      updates += 1;
      if (updates === 1 || updates % 20 === 0) {
        trace("play:timeupdate", undefined, Math.round(player.currentTime));
      }
    });
    let playing = false;
    const watchdogMs = this.deps.watchdogMs;
    if (watchdogMs !== undefined) {
      if (this.watchdog !== null) clearTimeout(this.watchdog);
      this.watchdog = setTimeout(() => {
        if (stale() || playing) return;
        const p = player as { readyState?: unknown; paused?: unknown };
        trace(
          "play:stalled",
          p.paused === true ? "paused" : "not-paused",
          typeof p.readyState === "number" ? p.readyState : undefined,
        );
        trace("play:buffered", undefined, player.buffered.length);
      }, watchdogMs);
    }
    const onPlaying = (): void => {
      playing = true;
      if (this.watchdog !== null) clearTimeout(this.watchdog);
      this.watchdog = null;
      trace("play:playing");
      if (!stale()) this.deps.onPlaying?.();
    };
    player.addEventListener("playing", onPlaying);
    this.tuneListeners.push(["playing", onPlaying]);

    const mediaSource = platform.createMediaSource();
    if (this.current === player) this.mediaSource = mediaSource;
    // The event can fire inside the `src` setter (spike), so the listener goes first.
    const opened = new Promise<void>((resolve) => {
      mediaSource.addEventListener("sourceopen", () => {
        trace("play:sourceopen");
        resolve();
      });
    });
    const url = platform.createObjectUrl(mediaSource);
    if (this.current === player) this.objectUrl = url;
    else platform.revokeObjectUrl?.(url);
    player.src = url;
    try {
      player.play();
    } catch (e) {
      trace("play:playthrew", errorClass(e));
      if (!stale()) this.deps.onError("player");
      return;
    }

    let buffer: SourceBufferLike | null = null;
    let audioRefused = false;
    const sink: FeederSink = {
      append: async (data) => {
        if (buffer === null) {
          // The first thing appended is the init segment; a server stream's buffer type is read from it.
          const choice: SourceBufferChoice =
            typeof target.sourceBufferType === "string"
              ? { type: target.sourceBufferType, hasAudio: false }
              : target.sourceBufferType(data);
          carriesAudio = choice.hasAudio;
          if (mediaSource.readyState !== "open") await opened;
          try {
            buffer = mediaSource.addSourceBuffer(choice.type);
            trace("play:buffer", choice.hasAudio ? "with-audio" : "no-audio");
          } catch (e) {
            trace("play:bufferrefused", errorClass(e));
            audioRefused = choice.hasAudio;
            throw e;
          }
        }
        const ready = buffer;
        trace("play:append", undefined, data.byteLength);
        await new Promise<void>((resolve, reject) => {
          ready.addEventListener("updateend", () => resolve());
          try {
            ready.appendBuffer(data);
          } catch (e) {
            trace("play:appendthrew", errorClass(e), data.byteLength);
            reject(e);
          }
        });
      },
      endOfStream: () => mediaSource.endOfStream(),
    };

    try {
      await runFeeder({
        fetch: target.fetch,
        sink,
        playlistUrl: target.playlistUrl,
        headers: target.headers,
        startOffsetMs: target.startOffsetMs,
        isCancelled: stale,
        sleep: this.deps.sleep,
        bufferedAheadMs: () =>
          player.buffered.length === 0
            ? 0
            : (player.buffered.end(player.buffered.length - 1) -
                player.currentTime) *
              1000,
        // The segments carry the media's own timestamps, so the picture starts at the offset by seeking there.
        onFirstSegment: () => {
          trace(
            "play:firstsegment",
            undefined,
            Math.round(target.startOffsetMs),
          );
          player.currentTime = target.startOffsetMs / 1000;
          if (!stale()) this.placed = true;
          // Debug builds only: where the element really is after the jump, and where its buffer ends, in whole
          // milliseconds. A seek that lands near zero (#125) shows here as a buffer ending near zero.
          const atMs = Math.round(player.currentTime * 1000);
          trace("play:seekedto", undefined, atMs);
          if (player.buffered.length > 0) {
            const endMs = Math.round(
              player.buffered.end(player.buffered.length - 1) * 1000,
            );
            trace("play:bufferend", undefined, endMs);
          }
        },
      });
    } catch (e) {
      trace(
        "play:feedfailed",
        e instanceof FeederError ? e.kind.toLowerCase() : errorClass(e),
        e instanceof FeederError && e.status !== null ? e.status : undefined,
      );
      if (!stale()) {
        this.deps.onError(
          audioRefused
            ? "audio"
            : e instanceof FeederError
              ? "stream"
              : "player",
        );
      }
    }
  }
}
