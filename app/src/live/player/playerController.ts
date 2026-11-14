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
  /** HTMLMediaElement readyState (0 to 4); optional so a fake need not have it. Traced in debug builds only. */
  readonly readyState?: number;
  readonly buffered: {
    readonly length: number;
    end(index: number): number;
    /** Optional so a fake need not have it; traced in debug builds only. */
    start?(index: number): number;
  };
  play(): unknown;
  pause(): void;
  addEventListener(type: "error" | "playing", listener: () => void): void;
}

export interface PlayerPlatform<P extends PlayerLike> {
  createPlayer(): P;
  createMediaSource(): MediaSourceLike;
  /** The `blob:` style URL that attaches a media source to a player. */
  createObjectUrl(source: MediaSourceLike): string;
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
}

type HlsTarget = Extract<PlaybackTarget, { kind: "hlsMse" }>;

export class PlayerController<P extends PlayerLike> {
  private generation = 0;

  private current: P | null = null;

  private watchdog: ReturnType<typeof setTimeout> | null = null;

  // Starts and stops run one after another, so a player is released before the next one is made.
  private job: Promise<void> = Promise.resolve();

  constructor(private readonly deps: PlayerControllerDeps<P>) {}

  /** Plays `target`, replacing whatever plays now. */
  start(target: HlsTarget): void {
    const run = ++this.generation;
    this.job = this.job
      .then(() => this.release())
      .then(() => this.play(run, target));
  }

  /** Stops the feed and releases the player. Resolves when it is released. Safe to call at any time, repeatedly. */
  stop(): Promise<void> {
    this.generation++;
    this.job = this.job.then(() => this.release());
    return this.job;
  }

  private async release(): Promise<void> {
    const player = this.current;
    if (player === null) return;
    this.current = null;
    if (this.watchdog !== null) clearTimeout(this.watchdog);
    this.watchdog = null;
    this.deps.onPlayer(null);
    try {
      player.pause();
    } catch {
      // Already gone: nothing to do.
    }
    try {
      await player.deinitialize();
    } catch {
      // The player is being dropped either way; the platform's message is not kept.
    }
  }

  private async play(run: number, target: HlsTarget): Promise<void> {
    const stale = (): boolean => this.generation !== run;
    if (stale()) return;
    const { platform } = this.deps;
    const player = platform.createPlayer();
    this.current = player;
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
    this.deps.onPlayer(player);
    await this.deps.sleep(this.deps.attachDelayMs);
    if (stale()) return;

    // Whether the stream the source buffer was opened for carries audio; known once the init segment is in.
    let carriesAudio = false;
    player.addEventListener("error", () => {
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
    });
    // Debug: what the player does after the first segment, and a note if it is still not playing after 10 s.
    // The player type names only the events the controller needs; these debug ones go through a looser view of it.
    const onAny = (type: string, listener: () => void): void =>
      (
        player as unknown as {
          addEventListener(t: string, l: () => void): void;
        }
      ).addEventListener(type, listener);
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
    player.addEventListener("playing", () => {
      playing = true;
      if (this.watchdog !== null) clearTimeout(this.watchdog);
      this.watchdog = null;
      trace("play:playing");
      if (!stale()) this.deps.onPlaying?.();
    });

    const mediaSource = platform.createMediaSource();
    // The event can fire inside the `src` setter (spike), so the listener goes first.
    const opened = new Promise<void>((resolve) => {
      mediaSource.addEventListener("sourceopen", () => {
        trace("play:sourceopen");
        resolve();
      });
    });
    player.src = platform.createObjectUrl(mediaSource);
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
          ready.addEventListener("updateend", () => {
            // Diagnostic: where the buffer ends after this append, and the playhead.
            const ranges = player.buffered;
            trace(
              "play:updateend",
              `ranges-${Math.min(ranges.length, 9)}`,
              ranges.length === 0
                ? undefined
                : Math.round(ranges.end(ranges.length - 1) * 1000),
            );
            trace(
              "play:time",
              undefined,
              Math.round(player.currentTime * 1000),
            );
            resolve();
          });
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

    let lastTimelineTraceMs = 0;
    try {
      await runFeeder({
        fetch: target.fetch,
        sink,
        playlistUrl: target.playlistUrl,
        headers: target.headers,
        startOffsetMs: target.startOffsetMs,
        isCancelled: stale,
        sleep: this.deps.sleep,
        bufferedAheadMs: () => {
          const ranges = player.buffered;
          const ahead =
            ranges.length === 0
              ? 0
              : (ranges.end(ranges.length - 1) - player.currentTime) * 1000;
          // Diagnostic (debug builds only, see debugTrace): while the feeder holds back, once a second, the timeline it
          // sees: currentTime, readyState, and each buffered range, in milliseconds.
          const now = Date.now();
          if (ahead >= 16_000 && now - lastTimelineTraceMs >= 1000) {
            lastTimelineTraceMs = now;
            trace(
              "play:hold",
              `ready-${player.readyState ?? "unknown"}`,
              Math.round(ahead),
            );
            trace(
              "play:time",
              undefined,
              Math.round(player.currentTime * 1000),
            );
            for (let r = 0; r < ranges.length && r < 4; r++) {
              const start = ranges.start?.(r);
              if (start !== undefined) {
                trace("play:range-start", `r${r}`, Math.round(start * 1000));
              }
              trace(
                "play:range-end",
                `r${r}`,
                Math.round(ranges.end(r) * 1000),
              );
            }
          }
          return ahead;
        },
        // The segments carry the media's own timestamps, so the picture starts at the offset by seeking there.
        // The picture starts at the offset by seeking there, measured from where the first segment's media really
        // begins in the buffer: fragmented MP4 keeps the media's own timestamps (the buffer starts at the segment's
        // start), but an MPEG-TS transcode starts its timestamps about 10 s in (measured on the stick: 10.083 s for a
        // segment at 0). Seeking to the bare offset left the playhead in a hole before the data (readyState 1).
        onFirstSegment: (segmentStartMs) => {
          const ranges = player.buffered;
          const bufferStartS =
            ranges.length > 0 && ranges.start !== undefined
              ? ranges.start(0)
              : segmentStartMs / 1000;
          const seekS =
            bufferStartS + (target.startOffsetMs - segmentStartMs) / 1000;
          trace(
            "play:firstsegment",
            undefined,
            Math.round(target.startOffsetMs),
          );
          trace("play:seek", undefined, Math.round(seekS * 1000));
          player.currentTime = seekS;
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
