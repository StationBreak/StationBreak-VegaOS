import type { PlaybackTarget } from "../playbackSource";
import { errorClass, trace, traceFields } from "../../debugTrace";
import { checkSeek } from "./seekCheck";
import type { EngineFailure, EngineSource, StreamEngine } from "./streamEngine";
import { ViewHandle } from "./viewHandle";

// Owns one player at a time: creates it, hands each tune to an engine the platform makes (Shaka on Vega), and releases
// it on `stop` or when the next `start` replaces it. The release follows Amazon's documented teardown order: the
// tune's listeners, the surface handle, a pause, the engine, then the player. No React or Vega imports: the platform's
// player and engine are passed in (see `w3cPlatform.ts`), so the ordering that matters (listener before load, nothing
// reported after a stop, a player always released) is tested with fakes. Nothing here logs, and no error it reports
// carries a URL or platform text.

export interface PlayerLike {
  initialize(): Promise<void>;
  deinitialize(): Promise<void>;
  /** Frees the player before it returns (W3C media `VideoPlayer`): what going to the background needs; optional on a fake. */
  deinitializeSync?(timeoutInMs: number): unknown;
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
  /** Hands the player the captions view's handle, so text tracks are drawn there; optional (#88). */
  setCaptionViewHandle?(handle: string): void;
  /** Takes the captions view's handle back before the player is dropped; optional, paired with the above (#88). */
  clearCaptionViewHandle?(handle: string): void;
  /** The decoded video's size in pixels, when the platform offers it; read only by the debug tick line. */
  readonly videoWidth?: number;
  readonly videoHeight?: number;
  /** Whether the element is paused, when the platform offers it; read only by the debug tick line. */
  readonly paused?: boolean;
  /** The element's ready state (0 to 4), when the platform offers it; read only by the debug alive trace. */
  readonly readyState?: number;
  /** The decoded and dropped frame counts, when the platform offers them; read only by the debug alive trace. */
  getVideoPlaybackQuality?(): {
    readonly totalVideoFrames: number;
    readonly droppedVideoFrames: number;
  };
}

/** How long `releaseNow` lets the platform take (Amazon's figure for a release on the way to the background). */
const DEINIT_SYNC_TIMEOUT_MS = 1000;

/** How far below the loaded start the reported position may be and still count (a keyframe before it). */
const START_TOLERANCE_MS = 2000;

/**
 * How many reads (the first `playing`, then the next `playing` and `timeupdate` events) the landing check gives a position it
 * cannot say yet before it says so and stops. Small on purpose: a position is hidden below the start, so waiting long would end
 * with an ordinary playhead judged as a landing.
 */
const LANDING_READS = 5;

/** How long after play() the debug first-position read keeps trying (a position can stay hidden for about 5 s on the stick). */
const FIRST_POSITION_GIVE_UP_MS = 15_000;

export interface PlayerPlatform<P extends PlayerLike> {
  createPlayer(): P;
  /** Makes the engine that plays one tune on `player` (Shaka on Vega). Called after the player is initialised. */
  createEngine(player: P, source: EngineSource): StreamEngine;
  /**
   * Hands the platform's media controls (remote transport keys, voice) for `player` to the app (#131). Optional: a
   * platform without them, and the tests, leave it out. Must not throw.
   */
  focusControls?(player: P): void;
}

/**
 * `stream`: the feed failed (network, a missing part, a stream the app cannot play). `player`: the player itself did.
 * `timeout`: nothing played within `playTimeoutMs` (the Fire's TuneFailure.TIMEOUT).
 */
export type PlayerErrorKind = "stream" | "player" | "timeout";

/**
 * What the platform's player says about the audio focus it holds for the app (#199): `paused`, it paused itself for a
 * while; `granted`, it resumed itself; `lost`, it paused itself for good and the app shall stop playback.
 */
export type AudioFocusEvent = "paused" | "granted" | "lost";

/** The player's own event names for [AudioFocusEvent]; custom events of the Vega media element, not the W3C set. */
const AUDIO_FOCUS_EVENTS: ReadonlyArray<readonly [string, AudioFocusEvent]> = [
  ["audiofocuspaused", "paused"],
  ["audiofocusgranted", "granted"],
  ["audiofocuslost", "lost"],
];

export interface PlayerControllerDeps<P extends PlayerLike> {
  readonly platform: PlayerPlatform<P>;
  readonly sleep: (ms: number) => Promise<void>;
  /** The player to draw, or null when there is none. Called on the JS thread, in order. */
  readonly onPlayer: (player: P | null) => void;
  /**
   * `httpStatus` is the failure's HTTP status when it came from a bad-status answer (never a URL or message); a 401 or 403 is
   * the session's business, which a caller must not answer with a transcode.
   */
  readonly onError: (kind: PlayerErrorKind, httpStatus?: number) => void;
  /** The current tune's player gained, lost or regained audio focus (#199). Optional; never called for a stopped tune. */
  readonly onAudioFocus?: (event: AudioFocusEvent) => void;
  /** Debug: after this long without "playing", trace the player's state once. Unset: no watchdog. */
  readonly watchdogMs?: number;
  /**
   * How long a tune may go without a first picture before it is reported as a "timeout" (the Fire's PLAYING_TIMEOUT, 20 s,
   * which covers the load too). Unset: no timeout.
   */
  readonly playTimeoutMs?: number;
  /**
   * The first tune's own limit (the Fire's COLD_PLAYING_TIMEOUT, 45 s) and the claim that says whether this tune is that one: the
   * claim is called once per tune that arms a timeout, and true only for the first of the process; a true claim is spent whatever
   * the tune's outcome (`getAndSet(false)`), so a retry, a seek or a resume (each later than it) gets `playTimeoutMs`. Unset: every
   * tune gets `playTimeoutMs`.
   */
  readonly coldPlay?: {
    readonly timeoutMs: number;
    readonly claim: () => boolean;
  };
  readonly onPlaying?: () => void;
  /** A `seek` of the current tune is done: `seeked`, or for one short of data a pause. Not said when `playing` ends it. */
  readonly onSeeked?: () => void;
  /**
   * The first picture of a tune played, but not within the check's tolerance of where it was asked to start (Fire's SeekCheck,
   * 2 s): a position later than that. Deliberately one-sided: a position below the start by more than the tolerance is hidden
   * (a player reports 0 right after a load until it reaches the start, see `positionMs`), so an early landing is never a miss,
   * and nothing is called for it, for a position that cannot be read, or for a stopped tune. Optional.
   */
  readonly onLandingMiss?: () => void;
  /**
   * The current tune's file ended (the player's `ended` event). Not called for a tune that is over (a stop, a newer tune). The screen
   * decides what that means: before the block's end it holds the ident card to the block's end (Fire's Held.Ended -> holdIdent). Optional.
   */
  readonly onEnded?: () => void;
  /**
   * Debug builds only (a trace): the tune's first readable position, in whole ms, said once. Read on the playing and timeupdate events
   * apart from the landing check (whose five reads can run out while a player still reports a hidden position), until the first
   * `FIRST_POSITION_GIVE_UP_MS` of the tune have passed. A handler that throws is ignored; it can never change what the landing check does.
   * Absent: nothing is read for it. Optional.
   */
  readonly onFirstPosition?: (positionMs: number) => void;
  /**
   * Keep ONE player across tunes (the screen's `REUSE_PLAYER_ACROSS_TUNES`; absent or false: as before, a player is kept once, for the
   * fallback only). With it, every `start(target, { keepPlayer: true })` keeps the player (the engine is destroyed, the tune's listeners
   * taken back, the player paused), the surface handle is cleared before the new load and set again once it is ready, and a reused tune
   * that fails (the engine, its load, the player) releases the player at once, so the next tune makes a fresh one; a player's FIRST tune that fails is
   * left to the screen's fallback, which may keep it, while a tune that throws releases the player kept or not. Needs `reusePlayer: true`.
   */
  readonly reuseAcrossTunes?: boolean;
  /**
   * Debug builds only (the screen passes it then): the screen's own fields for the compact `live:tick` line (its status, tune number,
   * whether the guide is open: whole numbers). Absent: only the controller's own fields.
   */
  readonly tickExtras?: () => {
    readonly st: number;
    readonly tn: number;
    readonly gd: number;
  };
  /**
   * Debug builds only: when each sign of a first picture came, as `Date.now()` stamps (`null` while it has not): `playing` (the player's
   * `playing` event), `update` (its first `timeupdate`), `frames` (the first poll that saw a video frame count above 0; null when the
   * platform has no `getVideoPlaybackQuality`). Called at the first `timeupdate` and again `frameRepeatMs` and twice that later, so a lossy
   * log still catches one. Absent: nothing is polled and nothing is said.
   */
  readonly onFrameSignals?: (signals: FrameSignals) => void;
  /** Seams for the first-frame signals: the repeat period (default 1000 ms) and the frame-count poll period (default 100 ms). */
  readonly frameRepeatMs?: number;
  readonly framePollMs?: number;
  /** The debug alive trace's period in ms (the screen passes it in debug builds only); absent: no trace and no timer. */
  readonly aliveMs?: number;
  /**
   * How long to wait after a player is deinitialised before anything else runs (the next tune's player is made then):
   * time for the platform to finish freeing it (#124). Optional; 0 when absent.
   */
  readonly releaseSettleMs?: number;
  /**
   * Whether the fallback may reuse a player (`dropEngine`, `start` with `keepPlayer`). Not true: both do what `stop` and
   * `start(target)` do, the full release and a new player every tune, as before the reuse existed; so this is also the kill
   * switch. Optional; false when absent: the app asks for the reuse (`LiveScreen`).
   */
  readonly reusePlayer?: boolean;
}

/** The stamps `onFrameSignals` hands over (see there). */
export interface FrameSignals {
  readonly playCalledAt: number;
  readonly playing: number | null;
  readonly update: number | null;
  readonly frames: number | null;
  /** Whether the platform has a decoded-frame counter at all (then `frames` null means "not seen yet", else "cannot say"). */
  readonly counter: boolean;
}

/** How `start` begins the tune. */
export interface StartOptions {
  /**
   * Keep the current player, with its surface and captions, and replace only its engine (the fallback of a failed copy,
   * after `dropEngine`). It is a request: a player that is gone, was never initialized, or has reported an error (its
   * element or its `play()`) is released in full and a new one made, and so is one that was kept already: a player is kept
   * once, whatever the caller does (`FallbackPolicy.take` is the caller's own once per tune). `reusePlayer` not true refuses it.
   */
  readonly keepPlayer?: boolean;
}

type HlsTarget = Extract<PlaybackTarget, { kind: "hlsMse" }>;

export class PlayerController<P extends PlayerLike> {
  private generation = 0;

  /** A player `release` has detached and not yet deinitialized. */
  private dying: P | null = null;
  private current: P | null = null;
  // Whether the current player has made its start jump. Until then its position is the new stream's 0, not the media's,
  // and the transport would read a seek's rebuild as being far behind live (#132).
  private placed = false;

  // Where the current tune's load started, in milliseconds: the player reports a position before it is there.
  private startMs = 0;

  // Whether the current player has reported an error (its element's error event, at any time until it is released, even while
  // an engine is being torn down; or a `play()` that threw): such a player is never kept for a second stream.
  private playerFailed = false;

  // Whether the current player has been kept for a second stream already: it is kept once.
  private reused = false;

  // The tunes played on the current player since it was made (debug trace `reuse:tune`, so the Nth flip shows).
  private tunes = 0;

  // The player's own error listener, put on in `openPlayer` and taken off in `release` only (the tune's listeners go sooner).
  private failureListener: (() => void) | null = null;

  // Whether the current player has finished `initialize()`. Its surface handle is only given after that, as on Vega.
  private initialised = false;

  // The video surface (#124) and the captions view (#88): which handle each view holds, and which player holds it.
  private readonly surface = new ViewHandle<P>(
    (player, handle) => {
      if (player.setSurfaceHandle === undefined) return;
      player.setSurfaceHandle(handle);
      // Debug builds only: the video surface was given to the player (said after the call returned).
      trace("play:surface", "given");
    },
    (player, handle) => {
      if (player.clearSurfaceHandle === undefined) return;
      player.clearSurfaceHandle(handle);
      // Debug builds only: the video surface was taken back from the player (said after the call returned).
      trace("play:surface", "taken");
    },
  );

  private readonly captions = new ViewHandle<P>(
    (player, handle) => player.setCaptionViewHandle?.(handle),
    (player, handle) => player.clearCaptionViewHandle?.(handle),
  );

  // The engine playing the current tune, once one has been made (#124, #127).
  private engine: StreamEngine | null = null;

  // The engine whose `load` is in progress, if any: what `interrupt` destroys.
  private loading: StreamEngine | null = null;

  // Every listener `play` put on the player for the current tune, so `release` can take them back (#124).
  private tuneListeners: Array<[string, () => void]> = [];

  private watchdog: ReturnType<typeof setTimeout> | null = null;
  private playTimeout: ReturnType<typeof setTimeout> | null = null;
  // The current tune's stall timer, for `resume` to arm; null between tunes.
  private armResumeStall: (() => void) | null = null;
  // The current tune's seek timer, for `seek` to arm; null until the tune has played, and between tunes.
  private armSeekStall: (() => void) | null = null;
  // How many `seek`s are out: the last one's `seeked` is the one to report (the engine's own seek at the load is not).
  private seeksOut = 0;
  // Debug builds only: the alive trace's timer, while a tune is loaded.
  private aliveTimer: ReturnType<typeof setInterval> | null = null;
  // Debug builds only: the first-frame poll and its repeated reports, while a tune is loaded.
  private frameTimer: ReturnType<typeof setInterval> | null = null;
  private frameEmits: Array<ReturnType<typeof setTimeout>> = [];

  // Starts and stops run one after another, so a player is released before the next one is made.
  private job: Promise<void> = Promise.resolve();

  constructor(private readonly deps: PlayerControllerDeps<P>) {}

  /** Plays `target`, replacing whatever plays now: the player is released in full and a new one made (#124), unless `options` keep it. */
  start(target: HlsTarget, options: StartOptions = {}): void {
    const run = ++this.generation;
    this.interrupt();
    this.job = this.job
      .then(async () => {
        // Decided when the turn comes, not when asked: the player may have failed or gone meanwhile.
        const refusal = options.keepPlayer === true ? this.refusal() : null;
        const keep = options.keepPlayer === true && refusal === null;
        // Debug builds only: why a reuse that was asked for was not made (a fixed word), so a stick run shows whether it happens.
        // The first tune of a player (nothing to keep yet) is not a refused reuse when the player is kept across tunes.
        if (
          refusal !== null &&
          !(
            this.deps.reuseAcrossTunes === true && refusal === "not-initialised"
          )
        ) {
          trace("play:reuserefused", refusal);
        }
        if (keep) this.reused = true;
        if (keep && this.deps.reuseAcrossTunes === true) {
          const began = __DEV__ ? Date.now() : 0;
          // As the full release orders it: the surface handle goes back BEFORE the engine is destroyed, and is held back until the new
          // load is ready (an `attachSurface` meanwhile waits), then set again in `play` (#124: clear, load, set, play).
          this.surface.holdBack();
          if (this.current !== null) this.surface.release(this.current);
          await this.releaseEngine();
          // Debug builds only: how long the reset between tunes took, in whole ms.
          if (__DEV__) trace("reuse:reset", undefined, Date.now() - began);
        } else {
          await (keep ? this.releaseEngine() : this.release());
        }
        return keep;
      })
      .then((keep) => this.play(run, target, keep))
      .catch((e: unknown) => {
        // Anything a tune throws (the platform, the engine's setup) ends that tune, reported once, and never the chain:
        // a rejected chain would skip every later release and leave the player playing.
        trace("play:threw", errorClass(e));
        if (this.generation === run) {
          this.deps.onError("player");
          // A tune of a kept player that threw: it is not kept for the next one and is released now.
          if (this.deps.reuseAcrossTunes === true && this.current !== null) {
            this.dropFailedKept(this.current);
          }
        }
      });
  }

  /**
   * Gives up the current tune, for a fallback that follows: the engine is destroyed (now, in the job chain) and the tune's
   * listeners are taken back, and the player stays initialized with its surface, for `start(target, { keepPlayer: true })`.
   * The caller asks for the next stream meanwhile, so the teardown and that request overlap. Until that `start`, the player
   * has no engine and `resume` does nothing. Whether the player is kept is decided by that `start`; a `stop`, or a `start`
   * without `keepPlayer`, releases it in full. Without `reusePlayer: true`, or when the player has already failed, this is `stop`.
   */
  dropEngine(): void {
    // A player that has already failed will not be kept (`refusal`): its full release starts now, so its teardown and the settle
    // wait overlap the describe, as the early release of a channel change does, and not after the answer.
    if (this.deps.reusePlayer !== true || this.playerFailed) {
      this.stop();
      return;
    }
    this.generation++;
    this.interrupt();
    this.job = this.job.then(async () => {
      // Kept across tunes: the surface handle goes back BEFORE the engine is destroyed, as the full release orders it, and is held back
      // until the next load is ready (`start`, `play`).
      if (this.deps.reuseAcrossTunes === true && this.current !== null) {
        this.surface.holdBack();
        this.surface.release(this.current);
      }
      await this.releaseEngine();
    });
  }

  /**
   * Releases the player before returning, for the app going to the background: Vega ends an app that still holds its player a moment
   * after that (#921), and `stop` frees it only after awaited work. Amazon asks for `deinitializeSync` here. The engine's teardown is
   * started and not waited for. Safe to call at any time, repeatedly, and after `stop`.
   */
  releaseNow(): void {
    this.generation++;
    this.interrupt();
    const current = this.current;
    const player = current ?? this.dying;
    if (player === null) return;
    const engine = this.engine;
    if (current !== null) this.detach(current);
    this.dying = null;
    try {
      player.pause();
    } catch {
      // Already gone: nothing to do.
    }
    engine?.destroy().catch(() => undefined);
    try {
      if (player.deinitializeSync !== undefined) {
        player.deinitializeSync(DEINIT_SYNC_TIMEOUT_MS);
      } else {
        player.deinitialize().catch(() => undefined);
      }
    } catch {
      // The player is being dropped either way; the platform's message is not kept.
    }
    trace("play:releasednow");
  }

  /** Stops the tune and releases the player. Resolves when it is released. Safe to call at any time, repeatedly. */
  stop(): Promise<void> {
    this.generation++;
    this.interrupt();
    this.job = this.job
      .then(() => this.release())
      .catch(() => {
        // `release` drops the player whatever fails; nothing to report, and the chain must go on.
      });
    return this.job;
  }

  /**
   * Destroys the engine of a load still in progress at once, outside the job chain, so it (and its retries) stops
   * fetching now rather than when its turn in the chain comes; `release` then finds it destroyed already. A tune that
   * has loaded is idle in the chain, so its release runs at once, in the documented order.
   */
  private interrupt(): void {
    // A stop or a new tune is asked for: the player is on its way out, though not released yet, and is not to be seeked.
    this.armSeekStall = null;
    this.seeksOut = 0;
    const engine = this.loading;
    if (engine === null) return;
    engine.destroy().catch(() => {
      // An engine's destroy never rejects; nothing to report if one did.
    });
  }

  /**
   * Records the video surface handle the view made (#124). The current player is given it now if it has finished
   * initializing, or by `play` once it has; it is given once per handle.
   */
  attachSurface(handle: string): void {
    // Debug builds only: the surface VIEW was made (apart from the handle being given or taken, `play:surface`).
    trace("play:view", "created");
    this.surface.created(handle, this.current, this.initialised);
  }

  /**
   * Debug builds only (the corner marker's read): the current player's decoded video frames and playhead, whole numbers, -1 where there is
   * no player or the platform does not say. Reads only.
   */
  debugSnapshot(): { frames: number; positionMs: number } {
    const player = this.current;
    const read = (get: (p: P) => number): number => {
      try {
        if (player === null) return -1;
        const value = get(player);
        return Number.isFinite(value) ? Math.round(value) : -1;
      } catch {
        return -1;
      }
    };
    return {
      frames: read((p) => p.getVideoPlaybackQuality?.().totalVideoFrames ?? -1),
      positionMs: read((p) => p.currentTime * 1000),
    };
  }

  /** Takes `handle` back from the current player, if it holds it, and forgets it as the view's surface (#124). */
  detachSurface(handle: string): void {
    // Debug builds only: the surface VIEW went.
    trace("play:view", "destroyed");
    this.surface.destroyed(handle, this.current);
  }

  /** Records the captions view's handle (#88); the current player is given it as it is given the surface. */
  attachCaptions(handle: string): void {
    this.captions.created(handle, this.current, this.initialised);
  }

  /** Takes the captions view's `handle` back from the current player, if it holds it, and forgets it (#88). */
  detachCaptions(handle: string): void {
    this.captions.destroyed(handle, this.current);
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

  /**
   * Plays the current player on, if there is one and it has an engine (between `dropEngine` and the next stream it has none,
   * and playing it would only start a player with nothing loaded). Errors are ignored, including a promise the platform rejects.
   */
  resume(): void {
    const player = this.current;
    if (player === null || this.engine === null) return;
    // A player kept across tunes whose tune failed is being released: nothing loaded, nothing to play.
    if (this.deps.reuseAcrossTunes === true && this.playerFailed) return;
    try {
      const played: unknown = player.play();
      if (played instanceof Promise) void played.catch(() => undefined);
    } catch {
      // Nothing to report.
    }
    this.armResumeStall?.();
  }

  /**
   * Seeks the current tune in place, as Fire seeks its one player: the picture holds meanwhile and a paused player stays
   * paused. `onSeeked` says when it is there; a seek that shows nothing within the play timeout is a failed play. False when
   * there is no playing tune to seek (none has played yet, it failed or ended, or a new one is being asked for): the caller
   * then tunes anew.
   */
  seek(toMs: number): boolean {
    const player = this.current;
    if (player === null || this.armSeekStall === null) return false;
    if (!this.placed || this.playerFailed) return false;
    if ((player as { ended?: unknown }).ended === true) return false;
    const from = this.startMs;
    // Before the move: a position below the start is hidden (`readPosition`), and a step back goes below it.
    this.startMs = toMs;
    this.seeksOut += 1;
    try {
      player.currentTime = toMs / 1000;
    } catch (e) {
      trace("play:seekthrew", errorClass(e));
      this.startMs = from;
      this.seeksOut -= 1;
      return false;
    }
    trace("play:seek", undefined, Math.round(toMs));
    this.armSeekStall();
    return true;
  }

  /**
   * The current player's position stops counting: a seek or a tune is being described, and the old player, still current
   * until the new one starts, keeps playing and reporting a position that is no longer the viewer's. Without this, a
   * step pressed while the describe is in flight stepped from that stale position, not from the seek's target (#125). The
   * next tune's player sets its own position once it is placed.
   */
  dropPosition(): void {
    this.placed = false;
  }

  /** The current player's media position in whole milliseconds, or null when there is no player or it cannot say. */
  positionMs(): number | null {
    const player = this.current;
    if (player === null || !this.placed) return null;
    const read = this.readPosition(player);
    return read.kind === "at" ? read.ms : null;
  }

  /**
   * What `player` says its position is: `at` a position, `hidden` (a number the controller does not trust yet), or
   * `unreadable` (the getter threw, or it is not a finite number).
   */
  private readPosition(
    player: P,
  ):
    | { readonly kind: "at"; readonly ms: number }
    | { readonly kind: "hidden" | "unreadable" } {
    let seconds: number;
    try {
      seconds = player.currentTime;
    } catch (e) {
      // The platform's getter can throw for a player in a bad state; a caller such as the key handler must not.
      trace("play:positionthrew", errorClass(e));
      return { kind: "unreadable" };
    }
    if (!Number.isFinite(seconds)) return { kind: "unreadable" };
    const ms = Math.round(seconds * 1000);
    // Right after a load the element reports 0 until it reaches the start it was loaded at (measured on the stick: about
    // 5 s); a Rewind read then stepped back from 0 and restarted the item. Until it is there, it cannot say. A position
    // never falls back below the start without a new load or a `seek`, each of which sets a new start.
    if (ms < this.startMs - START_TOLERANCE_MS) return { kind: "hidden" };
    return { kind: "at", ms };
  }

  /**
   * Debug builds only: every `ALIVE_MS` while the tune is current, the position, the element's ready state and its video frame counts (each only
   * when the platform has them), so a run can tell a picture that never played from one that plays black. Stops with the tune's timers.
   */
  private startAlive(player: P, stale: () => boolean, ms: number): void {
    if (this.aliveTimer !== null) clearInterval(this.aliveTimer);
    this.aliveTimer = setInterval(() => {
      if (stale()) return;
      // Each getter alone: one that throws says nothing and hides no other. The platform's message is not kept.
      try {
        trace("play:alive", undefined, Math.round(player.currentTime * 1000));
      } catch {
        // nothing
      }
      try {
        const ready = player.readyState;
        if (
          typeof ready === "number" &&
          Number.isInteger(ready) &&
          ready >= 0 &&
          ready <= 4
        ) {
          trace("play:ready", undefined, ready);
        }
      } catch {
        // nothing
      }
      try {
        const quality = player.getVideoPlaybackQuality?.();
        if (quality !== undefined) {
          trace("play:frames", "total", Math.round(quality.totalVideoFrames));
          trace(
            "play:frames",
            "dropped",
            Math.round(quality.droppedVideoFrames),
          );
        }
      } catch {
        // nothing
      }
      this.sayTick(player);
    }, ms);
  }

  /**
   * Debug builds only: the one compact line a lossy log can carry (`live:tick`): the element's ready state, paused flag, position, buffer
   * ahead of it, video frames decoded and dropped (each -1 when the platform does not say), whether the surface handle is given, then the
   * screen's own fields. Each field read alone.
   */
  private sayTick(player: P): void {
    const read = (get: () => number): number => {
      try {
        const value = get();
        return Number.isFinite(value) ? Math.round(value) : -1;
      } catch {
        return -1;
      }
    };
    const position = read(() => player.currentTime * 1000);
    let extras: { st: number; tn: number; gd: number } = {
      st: -1,
      tn: -1,
      gd: -1,
    };
    try {
      extras = this.deps.tickExtras?.() ?? extras;
    } catch {
      // The screen's fields are a trace; they never stop this one.
    }
    // Every field is whole numbers from `read` (-1 when the platform does not say), the surface flag, or the screen's three: reviewed
    // in `logLines.test.ts`, which also refuses a bare variable or a spread here. `su` is the app's own record that it GAVE the handle.
    traceFields("live:tick", {
      rs: read(() =>
        typeof player.readyState === "number" ? player.readyState : -1,
      ),
      pa: read(() =>
        typeof player.paused === "boolean" ? (player.paused ? 1 : 0) : -1,
      ),
      pos: position,
      bf: read(() => {
        const ranges = player.buffered;
        if (position < 0 || ranges.length === 0) return -1;
        return Math.max(0, ranges.end(ranges.length - 1) * 1000 - position);
      }),
      fr: read(() => player.getVideoPlaybackQuality?.().totalVideoFrames ?? -1),
      dr: read(
        () => player.getVideoPlaybackQuality?.().droppedVideoFrames ?? -1,
      ),
      vw: read(() => player.videoWidth ?? -1),
      vh: read(() => player.videoHeight ?? -1),
      su: this.surface.isGiven ? 1 : 0,
      st: extras.st,
      tn: extras.tn,
      gd: extras.gd,
    });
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

  private clearFrameTimers(): void {
    if (this.frameTimer !== null) clearInterval(this.frameTimer);
    this.frameTimer = null;
    for (const timer of this.frameEmits) clearTimeout(timer);
    this.frameEmits = [];
  }

  private clearTuneTimers(): void {
    if (this.watchdog !== null) clearTimeout(this.watchdog);
    this.watchdog = null;
    if (this.playTimeout !== null) clearTimeout(this.playTimeout);
    this.playTimeout = null;
    this.armResumeStall = null;
    this.armSeekStall = null;
    this.seeksOut = 0;
    if (this.aliveTimer !== null) clearInterval(this.aliveTimer);
    this.aliveTimer = null;
    this.clearFrameTimers();
  }

  private removeFailureListener(player: P): void {
    const listener = this.failureListener;
    this.failureListener = null;
    if (listener === null) return;
    try {
      player.removeEventListener?.("error", listener);
    } catch {
      // The platform's message is not kept.
    }
  }

  /**
   * A reused tune failed: the player is not kept for the next one and is released now, as `dropEngine` does for a failed player, so its
   * teardown does not wait for the next tune. `release` destroys the engine it still holds. Until then `resume` does nothing.
   */
  private dropFailedKept(player: P): void {
    if (this.current !== player) return;
    this.playerFailed = true;
    this.stop().catch(() => undefined);
  }

  /** Why `start` may not keep the current player (a fixed word, see `StartOptions.keepPlayer`), or null when it may. */
  private refusal():
    "switch-off" | "not-initialised" | "failed" | "already-reused" | null {
    if (this.deps.reusePlayer !== true) return "switch-off";
    // The ORDER matters: a failed player is released at the drop (`dropEngine`), so by the time `start` asks, `current` is null and
    // only `playerFailed` (cleared when the next player is made, `openPlayer`, and by nothing else) still says why. Keep this
    // check before `not-initialised`, and in step with the `playerFailed` condition in `dropEngine`.
    if (this.playerFailed) return "failed";
    if (this.current === null || !this.initialised) return "not-initialised";
    return this.reused && this.deps.reuseAcrossTunes !== true
      ? "already-reused"
      : null;
  }

  /** Pauses `player` and destroys its `engine`, whatever either says (the end of both releases). */
  private async stopEngine(
    player: P,
    engine: StreamEngine | null,
  ): Promise<void> {
    try {
      player.pause();
    } catch {
      // Already gone: nothing to do.
    }
    if (engine !== null) {
      try {
        await engine.destroy();
      } catch {
        // The engine is being dropped either way; its message is not kept.
      }
    }
  }

  /** Lets go of the current tune's engine and listeners and keeps the player, its surface and its captions. */
  private async releaseEngine(): Promise<void> {
    const player = this.current;
    if (player === null) return;
    const engine = this.engine;
    this.engine = null;
    this.clearTuneTimers();
    this.removeTuneListeners(player);
    this.placed = false;
    await this.stopEngine(player, engine);
  }

  /**
   * Lets go of the current player and its engine, in Amazon's documented order: the tune's listeners, the surface
   * handle, a pause, the engine, then the player itself. Resolves when everything is freed.
   */
  private async release(): Promise<void> {
    const player = this.current;
    if (player === null) return;
    const engine = this.engine;
    this.detach(player);
    this.dying = player;
    await this.stopEngine(player, engine);
    // `releaseNow` took it while the engine was going.
    if (this.dying !== player) return;
    try {
      await player.deinitialize();
    } catch {
      // The player is being dropped either way; the platform's message is not kept.
    }
    this.dying = null;
    const settleMs = this.deps.releaseSettleMs ?? 0;
    if (settleMs > 0) await this.deps.sleep(settleMs);
  }

  /** Takes `player`, the current one, out of the controller: its listeners, timers, surface and captions. */
  private detach(player: P): void {
    this.current = null;
    this.engine = null;
    this.clearTuneTimers();
    this.removeTuneListeners(player);
    this.removeFailureListener(player);
    this.deps.onPlayer(null);
    this.captions.release(player);
    this.surface.release(player);
    // A hold on the handle (a kept player's load under way) ends with the player it was for.
    this.surface.reset();
    this.initialised = false;
    this.placed = false;
  }

  /** Makes the player, initializes it, and gives it the surface, captions and controls; null when that failed or is stale. */
  private async openPlayer(stale: () => boolean): Promise<P | null> {
    const { platform } = this.deps;
    const player = platform.createPlayer();
    this.current = player;
    this.placed = false;
    this.initialised = false;
    this.playerFailed = false;
    this.reused = false;
    this.tunes = 0;
    trace("play:create");
    try {
      await player.initialize();
    } catch (e) {
      trace("play:initfailed", errorClass(e));
      if (!stale()) this.deps.onError("player");
      return null;
    }
    trace("play:initialized");
    // `releaseNow` took the player while it was initializing, so it may hold its resources after all: free it again.
    if (this.current !== player) {
      player.deinitialize().catch(() => undefined);
      return null;
    }
    if (stale()) return null;
    // Watches the player itself for an error for as long as it is held, so one that comes while an engine is being torn
    // down (the source is detached then) is not missed: such a player is not kept.
    const failed = (): void => {
      if (this.current === player) this.playerFailed = true;
    };
    this.failureListener = failed;
    player.addEventListener("error", failed);
    // The player can take a surface only once it is initialized; give it the view's handle if the view has one (#124).
    this.initialised = true;
    this.surface.ready(player);
    this.captions.ready(player);
    // Only a player still wanted takes the platform's media controls (crew:security on #134).
    try {
      platform.focusControls?.(player);
    } catch {
      // The platform's own controls stay in charge; the app's keys still work.
    }
    this.deps.onPlayer(player);
    // No wait for the surface: Amazon's Shaka sample loads right after initialize and setSurfaceHandle. A surface that comes
    // later is given to the player by `attachSurface`.
    return player;
  }

  private async play(
    run: number,
    target: HlsTarget,
    keep: boolean,
  ): Promise<void> {
    const stale = (): boolean => this.generation !== run;
    if (stale()) return;
    const kept = keep ? this.current : null;
    const player = kept ?? (await this.openPlayer(stale));
    if (player === null) return;
    if (kept !== null) trace("play:reuse");
    this.tunes += 1;
    // Debug builds only: the tune's number on this player (the first is 1), said for every reused one.
    if (kept !== null && this.deps.reuseAcrossTunes === true) {
      trace("reuse:tune", undefined, this.tunes);
    }
    // A tune of a kept player that fails in any way (still this tune's, still this player) makes the next tune a fresh player; called
    // AFTER the failure is reported, as it releases the player.
    const failedKept = (): void => {
      if (
        kept !== null &&
        this.deps.reuseAcrossTunes === true &&
        !stale() &&
        this.current === player
      ) {
        this.dropFailedKept(player);
      }
    };
    const { platform } = this.deps;

    const onPlayerError = (): void => {
      const code = (player as { error?: { code?: unknown } | null }).error
        ?.code;
      trace(
        "play:error",
        undefined,
        typeof code === "number" ? code : undefined,
      );
      if (!stale()) this.deps.onError("player");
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
    for (const [name, event] of AUDIO_FOCUS_EVENTS) {
      onAny(name, () => {
        trace("play:audiofocus", event);
        if (!stale()) this.deps.onAudioFocus?.(event);
      });
    }
    let updates = 0;
    // Fire's SeekCheck, judged once per tune from its first `playing` after the load, from the position the controller can say
    // (not the 0 a player gives right after a load). A position it cannot say is not judged, so it is never a miss; the next
    // few `playing` and `timeupdate` events read it again (LANDING_READS in all), and the last unjudged read is said as it is.
    let loaded = false;
    let landingSaid = false;
    let landingReads = 0;
    // Debug builds only: when `play()` was called, for the one summary line a tune prints at its first timeupdate after it
    // (a periodic event that reaches the log when single event lines have not, stick run 10 on #85).
    let playCalledAt: number | null = null;
    let summarySaid = false;
    // Debug builds only: the first-frame stamps (see `onFrameSignals`); null when the screen asked for none.
    const frameSignals =
      this.deps.onFrameSignals === undefined
        ? null
        : {
            playCalledAt: 0,
            playing: null as number | null,
            update: null as number | null,
            frames: null as number | null,
            counter: false,
          };
    const sayFrameSignals = (): void => {
      try {
        if (frameSignals !== null) {
          this.deps.onFrameSignals?.({
            ...frameSignals,
            counter: typeof player.getVideoPlaybackQuality === "function",
          });
        }
      } catch {
        // A trace handler: whatever it throws is not the tune's concern.
      }
    };
    const judgeLanding = (): void => {
      if (!loaded || landingSaid || stale()) return;
      landingReads += 1;
      const read = this.readPosition(player);
      if (read.kind !== "at") {
        if (landingReads >= LANDING_READS) {
          landingSaid = true;
          trace("play:landing", read.kind, landingReads);
        }
        return;
      }
      landingSaid = true;
      const verdict = checkSeek(this.startMs, read.ms);
      trace("play:landing", verdict.kind, verdict.errorMs);
      if (verdict.kind === "missed") this.deps.onLandingMiss?.();
    };
    // Debug builds only (the screen passes the handler then): the first readable position, said once, apart from the landing check. A
    // handler that throws is ignored, and the landing check never waits on it.
    let firstSaid = this.deps.onFirstPosition === undefined;
    const sayFirstPosition = (): void => {
      if (firstSaid || !loaded || stale()) return;
      if (
        playCalledAt !== null &&
        Date.now() - playCalledAt > FIRST_POSITION_GIVE_UP_MS
      ) {
        firstSaid = true;
        return;
      }
      const read = this.readPosition(player);
      if (read.kind !== "at") return;
      firstSaid = true;
      try {
        this.deps.onFirstPosition?.(read.ms);
      } catch {
        // A trace handler: whatever it throws is not the tune's concern, and its message is not kept.
      }
    };
    let playing = false;
    // Fire v1.0.0 watchEnd: a stall in a play that had reached playing, with no `playing` within the play timeout (20 s, never
    // the cold one), is a failed play (StallTimeout), so it takes the fallback and the one retry like any other. It shares
    // `playTimeout`, which `playing` and every teardown already clear; a pause, a seek or the end stops it too.
    const stopStallTimer = (): void => {
      if (!playing || this.playTimeout === null) return;
      clearTimeout(this.playTimeout);
      this.playTimeout = null;
    };
    const armStall = (seek = false): void => {
      const p = player as { paused?: unknown; seeking?: unknown };
      const stallMs = this.deps.playTimeoutMs;
      if (!playing || stale() || stallMs === undefined) return;
      if (!seek && (p.paused === true || p.seeking === true)) return;
      if (this.playTimeout !== null) clearTimeout(this.playTimeout);
      this.playTimeout = setTimeout(() => {
        this.playTimeout = null;
        // A viewer's seek that is only slow says nothing against the stream or the player: "timeout" is not remembered.
        if (!stale())
          this.deps.onError(this.seeksOut > 0 ? "timeout" : "player");
      }, stallMs);
    };
    // Fire's resume timer: a stall that began while paused sends no new `waiting` when play() is called again, so `resume` arms it.
    // A seek still out keeps its own timer, which ran through the pause.
    this.armResumeStall = () => {
      if (this.seeksOut === 0) armStall();
    };
    // A `waiting` with no picture since: during or before a seek it is not sent again when the seek lands.
    let waited = false;
    // A seek that has landed short of data and is still out.
    let held = false;
    onAny("waiting", () => {
      trace("play:waiting");
      waited = true;
      armStall();
    });
    onAny("playing", () => {
      if ((player as { seeking?: unknown }).seeking === true) return;
      waited = false;
      held = false;
    });
    // Fire's seek timer: the element's seek after the first picture (the viewer's `seek` included) shows a picture within the play
    // timeout, or the play fails. "seeked" or "playing" stops it (not one short of data, or a "playing" while still seeking).
    onAny("seeking", () => {
      held = false;
      armStall(true);
    });
    onAny("seeked", () => {
      // With two seeks out, a `seeked` while the element is still seeking is the older one's, queued: it lands nothing and the
      // newer one stays timed. A lone seek's lands whatever the element says.
      const element = player as { seeking?: unknown };
      if (this.seeksOut > 1 && element.seeking === true && !stale()) {
        this.seeksOut -= 1;
        return;
      }
      stopStallTimer();
      if (this.seeksOut === 0 || stale()) return;
      // Short of data to play on (below HAVE_FUTURE_DATA) after a `waiting`: the seek stays out and timed until `playing` is
      // its picture, so a stall is a seek's "timeout". A paused picture has its frame.
      const p = player as { readyState?: unknown; paused?: unknown };
      if (
        waited &&
        p.paused !== true &&
        typeof p.readyState === "number" &&
        p.readyState < 3
      ) {
        held = true;
        armStall(true);
        return;
      }
      this.seeksOut = 0;
      this.deps.onSeeked?.();
    });
    onAny("ended", stopStallTimer);
    onAny("pause", () => {
      // Fire `watchEnd`: a pause ends the stall's and the resume's timers, not a seek's. A seek with no data yet stays out
      // and timed, so a paused one that never gets any times out and is held.
      if (this.seeksOut === 0) return stopStallTimer();
      // A paused element sends no `playing`: a held seek has its frame, so it lands here.
      if (!held || stale()) return;
      stopStallTimer();
      held = false;
      this.seeksOut = 0;
      this.deps.onSeeked?.();
    });
    onAny("ended", () => {
      trace("play:ended");
      if (stale()) return;
      try {
        this.deps.onEnded?.();
      } catch {
        // The screen's handler: whatever it throws never reaches the platform's event dispatch, and its message is not kept.
      }
    });
    onAny("timeupdate", () => {
      if (playing) judgeLanding();
      if (playing) sayFirstPosition();
      // Only a timeupdate after `playing` is a sign of a picture: the engine's seek to the start fires one during the load, before play().
      if (
        frameSignals !== null &&
        frameSignals.update === null &&
        playing &&
        !stale()
      ) {
        frameSignals.update = Date.now();
        sayFrameSignals();
        // Again twice, so a lossy log still catches one; the timers end with the tune's.
        const every = this.deps.frameRepeatMs ?? 1000;
        for (const k of [1, 2]) {
          this.frameEmits.push(
            setTimeout(() => {
              if (!stale()) sayFrameSignals();
            }, every * k),
          );
        }
      }
      if (playCalledAt !== null && !summarySaid && !stale()) {
        summarySaid = true;
        // Fixed words and whole numbers: how the stream reaches the screen and the ms from play() to here; whether the
        // `playing` handler has run (1) or not (0); whether the first-play timer is still pending (1) or not (0).
        trace("play:summary", target.route, Date.now() - playCalledAt);
        // The start offset in whole ms, as `play:load` says it, so a picture time can be set against it.
        trace("play:summary", "offset", Math.round(target.startOffsetMs));
        trace("play:summary", "playing", playing ? 1 : 0);
        trace("play:summary", "timer", this.playTimeout !== null ? 1 : 0);
      }
      updates += 1;
      if (updates === 1 || updates % 20 === 0) {
        trace("play:timeupdate", undefined, Math.round(player.currentTime));
      }
    });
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
    const cold = this.deps.coldPlay?.claim() === true;
    const playTimeoutMs =
      cold && this.deps.coldPlay !== undefined
        ? this.deps.coldPlay.timeoutMs
        : this.deps.playTimeoutMs;
    if (playTimeoutMs !== undefined) {
      if (this.playTimeout !== null) clearTimeout(this.playTimeout);
      this.playTimeout = setTimeout(() => {
        this.playTimeout = null;
        if (stale() || playing) return;
        // Debug builds only: nothing played in time.
        trace("play:timeout");
        this.deps.onError("timeout");
      }, playTimeoutMs);
    }
    const onPlaying = (): void => {
      // A `playing` while the viewer's seek is still out is not its picture: "seeked" lands it, and the seek stays timed.
      const element = player as { seeking?: unknown };
      if (this.seeksOut > 0 && element.seeking === true && !stale()) return;
      if (!stale()) this.seeksOut = 0;
      playing = true;
      if (!stale()) {
        this.armSeekStall = () => {
          // The landing check was for the start: the viewer has moved on from it.
          landingSaid = true;
          armStall(true);
        };
      }
      if (this.watchdog !== null) clearTimeout(this.watchdog);
      this.watchdog = null;
      if (this.playTimeout !== null) clearTimeout(this.playTimeout);
      this.playTimeout = null;
      trace("play:playing");
      if (frameSignals !== null && frameSignals.playing === null) {
        frameSignals.playing = Date.now();
      }
      try {
        if (!stale()) this.deps.onPlaying?.();
      } finally {
        // The screen's handler must not be able to skip the landing check by throwing.
        judgeLanding();
        sayFirstPosition();
      }
    };
    player.addEventListener("playing", onPlaying);
    this.tuneListeners.push(["playing", onPlaying]);

    const engine = platform.createEngine(player, {
      playlistUrl: target.playlistUrl,
      headers: target.headers,
      fetch: target.fetch,
      subtitle: target.subtitle,
    });
    if (stale() || this.current !== player) {
      await engine.destroy();
      return;
    }
    this.engine = engine;
    // Whether the engine has already said this tune failed (an early report, a Shaka error event: every report of an engine is the
    // tune's failure, `StreamEngine.onError`): once said it is not said again by the load's own failure, and a load that then
    // succeeds does not play it.
    let engineFailed = false;
    engine.onError((failure) => {
      engineFailed = true;
      trace("play:enginefailed", failure.kind, failure.code ?? undefined);
      if (failure.httpStatus !== undefined) {
        trace("play:failstatus", undefined, failure.httpStatus);
      }
      if (!stale()) this.deps.onError(failure.kind, failure.httpStatus);
      failedKept();
    });
    trace("play:load", undefined, Math.round(target.startOffsetMs));
    this.loading = engine;
    let failure: EngineFailure | null;
    try {
      failure = await engine.load(target.startOffsetMs / 1000);
    } finally {
      if (this.loading === engine) this.loading = null;
    }
    if (stale()) return;
    if (failure !== null) {
      trace("play:loadfailed", failure.kind, failure.code ?? undefined);
      if (failure.httpStatus !== undefined) {
        trace("play:failstatus", undefined, failure.httpStatus);
      }
      if (!engineFailed) {
        this.deps.onError(failure.kind, failure.httpStatus);
      }
      // Said already, or just now: the first-play timers end too, so a tune that stays live cannot say a timeout as well.
      this.clearTuneTimers();
      failedKept();
      return;
    }
    if (engineFailed) {
      this.clearTuneTimers();
      return;
    }
    this.startMs = target.startOffsetMs;
    this.placed = true;
    loaded = true;
    // A kept player's surface handle was cleared before this load: it is set again now that the load is ready, before play (#124).
    if (kept !== null && this.deps.reuseAcrossTunes === true) {
      this.surface.ready(player);
    }
    // Debug builds only: where the element really is after the engine's seek, and where its buffer ends, in whole
    // milliseconds.
    const atMs = Math.round(player.currentTime * 1000);
    trace("play:seekedto", undefined, atMs);
    if (player.buffered.length > 0) {
      const endMs = Math.round(
        player.buffered.end(player.buffered.length - 1) * 1000,
      );
      trace("play:bufferend", undefined, endMs);
    }
    playCalledAt = Date.now();
    if (this.deps.aliveMs !== undefined)
      this.startAlive(player, stale, this.deps.aliveMs);
    if (frameSignals !== null) {
      frameSignals.playCalledAt = playCalledAt;
      // The first poll that sees a decoded frame, for up to 10 s; a platform without the count never sets it (`counter` false).
      const began = playCalledAt;
      // Any poll of an earlier tune is over before this one's starts.
      this.clearFrameTimers();
      const timer: ReturnType<typeof setInterval> = setInterval(() => {
        if (
          stale() ||
          frameSignals.frames !== null ||
          Date.now() - began > 10_000
        ) {
          // Its own handle, not whatever `this.frameTimer` holds by now.
          clearInterval(timer);
          if (this.frameTimer === timer) this.frameTimer = null;
          return;
        }
        try {
          const total = player.getVideoPlaybackQuality?.().totalVideoFrames;
          if (typeof total === "number" && total > 0) {
            frameSignals.frames = Date.now();
          }
        } catch {
          // Nothing: the platform's message is not kept.
        }
      }, this.deps.framePollMs ?? 100);
      this.frameTimer = timer;
    }
    try {
      // A W3C play() may answer with a promise; its rejection is not this tune's error, and must not go unhandled.
      const played: unknown = player.play();
      if (played instanceof Promise) void played.catch(() => undefined);
    } catch (e) {
      trace("play:playthrew", errorClass(e));
      this.playerFailed = true;
      if (!stale()) this.deps.onError("player");
    }
  }
}
