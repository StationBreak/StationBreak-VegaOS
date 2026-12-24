import {
  flagsOf,
  itemId,
  ok,
  type PlaybackInfo,
  type PlaybackRoute,
  LanguageCodes,
  libraryAccount,
  subtitlesOn,
  SUBTITLES_OFF,
  TrackCarry,
  trackPreferences,
  type DeviceCapabilities,
  type MediaSource,
  type MediaSourceId,
  type MediaStreamInfo,
  playbackRequest,
  routeOf,
  videoInterlaced,
  decodeUtf8Strict,
  type ItemId,
  type MediaServer,
  type MediaServerError,
  type PlaySessionId,
  type PlayingTracks,
  type ServerResult,
  type Session,
  type SubtitleCarry,
  type TrackChoiceStore,
  type TrackPickerChoice,
  type TrackPreferences,
} from "@stationbreak/core";
import {
  HlsUrls,
  isUrlUnderItemVideos,
  TOO_LARGE_CAUSE,
} from "@stationbreak/jellyfin";
import { traceWarmMemory } from "./memoryTrace";
import {
  cacheKeyOf,
  MAX_MASTER_BYTES,
  MAX_MEDIA_BYTES,
  mediaUrisOf,
  resolveUri,
  variantOf,
} from "./hlsWarm";
import {
  MAX_PLAYLIST_BYTES,
  MAX_SUBTITLE_BYTES,
  type StreamFetch,
  type StreamResponse,
} from "./streamFetch";
import {
  choiceOf,
  effectiveOf,
  exactChoice,
  judge,
  sameSession,
  withChoice,
  type PlayingProgramme,
  type ProgrammeChoice,
} from "./trackChoice";
import type {
  Chosen,
  DescribeOptions,
  PlaybackSource,
  PlaybackTarget,
  TrackChoosing,
} from "./playbackSource";
import type { TextSubtitle } from "./player/streamEngine";
import { FALLBACK_CAPABILITIES } from "./capabilityProbe";
import { DESCRIBE_TIMEOUT_MS } from "./liveTimings";
import { PRE_RESOLVE_LEAD_MS, PRE_RESOLVE_SLACK_MS } from "./liveTimings";
import { trace } from "../debugTrace";
import { limitsOf } from "./streamLimits";
import { monotonicMs } from "../input/quietGate";

// The route ladder is on: the video is copied into fragmented MP4 where the server says it can be (`routeOf`, the same ladder as
// Fire's PlaybackResolver minus direct play, which this app has no route for), and re-encoded where it cannot. A copy that
// fails or lands late gets the tune's one fallback, a forced transcode of the same version (`FallbackPolicy`, #321's player
// reuse). History: a copied stream once decoded garbled on the stick with MEDIA_ERR_DECODE (code 3) half a second after the
// first segment, before the manifest declared the audio services (#96), so every tune was a forced transcode until the tune
// latency audit (the transcode's start is most of a tune's time). `true` is the one-line revert.
const FORCE_TRANSCODE = false; // The one switch: true makes every tune a transcode; false turns the route ladder on (L2).

// A video the server says is interlaced is re-encoded even when it offers the copy: an interlaced copy is the suspected cause of the odd
// channels' failed copies on the stick (stick runs 14 and 15; the server's copy decision does not know the stick). Goes past the Fire,
// which has no such check. `false` is the one-line revert.
const TRANSCODE_INTERLACED = true;

// A copy that failed on the player is remembered per item for this run and session, so a repeat tune goes straight to a transcode (the
// odd channels' copies fail the same way on every tune). `false` is the one-line revert. At most `MAX_FAILED_COPIES` items; the oldest
// is forgotten first.
const REMEMBER_FAILED_COPIES = true;
export const MAX_FAILED_COPIES = 64;

// The neighbours' look-ahead (Fire's shipped resolve-only one): once the picture plays, the next channel up and down are described ahead
// (PlaybackInfo only: no player, no stream), so a flip to one skips that request. `false` is the one-line revert. At most
// `MAX_PREPARED` targets, each kept until its block ends (Fire `Neighbours`, #814) and then dropped, its PlaySession stopped.
const WARM_NEIGHBOURS = true;
// `MAX_PREPARED` bounds the answers KEPT and the look-aheads still counted live; it does not bound the PlaybackInfo requests that were
// ended but not yet answered (they run to the transport's own 15 s timeout): surfing quickly can have about one pair outstanding per few seconds.
// The next programme (`nextUp`) is one more, outside the bound.
export const MAX_PREPARED = 2;
/**
 * How long one look-ahead may take before it is given up (a request that never answers must not keep its item from being asked again).
 * The request itself is not aborted (the port's `playbackInfo` takes no signal): it ends by the transport's own whole-call timeout
 * (`ApiClient`'s `timeoutMs`, 15 s by default, the same for every token call), and an answer that lands after the limit is stopped.
 */
export const PREPARE_LIMIT_MS = 10_000;

// Level 2 of the look-ahead, still with no player (#124): for the ONE neighbour in the direction of the last flip, and only when it
// would be a COPY (a transcode is never started for a neighbour), its master playlist, the first variant's media playlist, that
// variant's init segment and its first segment are fetched through the same authorised fetch and kept in memory with its target (at most
// `WARM_BYTES_CAP` in all, dropped with it), and the flip's stream is answered from them, each once, when it asks for the same URL. `false`
// is the one-line revert. OFF by default: what it costs on the device (memory held up to 30 s), on the server (the first segment request
// starts a remux for a neighbour that may never be watched) and on the wire is unmeasured; a scratch build flips it on to measure.
const WARM_NEIGHBOUR_BYTES = false;
/** How long after a tune the kept bytes may still answer its fetch: Shaka asks for them at the start, so what is left after is dropped. */
export const WARM_USE_MS = 15_000;
export const WARM_BYTES_CAP = 8 * 1024 * 1024;
/** The longest item id remembered: Jellyfin's are 32 hex characters (36 with hyphens); `itemId` itself sets no length. */
export const MAX_ITEM_ID_CHARS = 64;

// A number per sign-in, for the memory above: made from the session object the holder keeps for one sign-in, held WEAKLY so the source
// never keeps a session (its token) alive, and not secret. In the app a sign-in is a new object (the holder drops the old one at sign-out), so it is a new number; the very same object set again would keep its number, but the memory is forgotten at sign-out first.
const sessionKeys = new WeakMap<Session, number>();
let nextSessionKey = 1;
function keyOfSession(session: Session): number {
  let key = sessionKeys.get(session);
  if (key === undefined) {
    key = nextSessionKey++;
    sessionKeys.set(session, key);
  }
  return key;
}

// Playback from the signed-in Jellyfin server: asks it for the item's playback info, builds the HLS master URL from ids
// and the session's own address, and gives the player a `fetch` that goes through the Jellyfin client's authorised bytes
// call. The token stays inside the client: this file never reads, holds or builds one, and the target it returns has no
// header. The client refuses any URL off the session's origin or off the item's own video path, strips any `api_key`
// from a URL, and refuses any answer past its size cap.
//
// The session is bound when a stream is described: a fetch made after the signed-in session is no longer that exact
// session (sign-out, a new sign-in) sends nothing, and the transcode is not asked to stop with a session that is gone.
//
// Privacy: nothing the server says (a URL, a title, an error text) is logged or put in an error; every failure here is a
// fixed `none` reason or a thrown fixed error the player reduces to a fixed kind.

/** The slice of the Jellyfin media server this source uses. `JellyfinMediaServer` is one. */
export interface ServerMedia {
  playbackInfo: MediaServer["playbackInfo"];
  stopEncoding: MediaServer["stopEncoding"];
  /** The library listing, used only to confirm a 403 (see `confirmRefused`); a media without it confirms nothing. */
  libraries?: MediaServer["libraries"];
  authorizedBytes(
    session: Session,
    url: string,
    options: {
      readonly item: ItemId;
      readonly maxBytes?: number;
      /** Gives up the request: one not yet sent is not sent, one in flight is cut. */
      readonly signal?: AbortSignal;
    },
  ): Promise<ServerResult<Uint8Array>>;
}

/** How long a tune waits for the device's track choices before playing with the server's defaults (#88). */
export const CHOICES_READ_LIMIT_MS = 1000;

/** How long a choice waits for the device to keep it before it counts as not kept (#88). */
export const CHOICE_SAVE_LIMIT_MS = 3000;

export interface ServerPlaybackOptions {
  /**
   * Called (at most once) when the server says the session has expired, while describing a stream or fetching one. The
   * wiring signs out through the session service, as it does for an expired session during a load.
   */
  readonly onSessionExpired?: () => void;
  /**
   * A test seam: whether the route ladder is on (the server is asked with the real flags and the video is copied when it says
   * it can be, `routeOf`, else always re-encoded). Absent: `!FORCE_TRANSCODE`, and that constant is the app's one switch.
   */
  readonly ladder?: boolean;
  /** A test seam: whether a video known to be interlaced is a transcode even when the server offers the copy. Absent: `TRANSCODE_INTERLACED`. */
  readonly transcodeInterlaced?: boolean;

  /** A test seam: whether the one neighbour's playlists and first bytes are kept ahead. Absent: `WARM_NEIGHBOUR_BYTES`. */
  readonly warmNeighbourBytes?: boolean;
  /** A test seam: whether the neighbours are described ahead. Absent: `WARM_NEIGHBOURS`. */
  readonly warmNeighbours?: boolean;
  /** A test seam: whether a failed copy is remembered for the item. Absent: `REMEMBER_FAILED_COPIES`. */
  readonly rememberFailedCopies?: boolean;
  /** The clock of the "valid" memory, in ms: monotonic where the runtime has one (tests pass their own). */
  readonly now?: () => number;
  /**
   * This device's capabilities for the server's playback request and the stream URL. The wiring passes the platform probe
   * (`vegaCapabilities`); without it the conservative table is used.
   */
  readonly capabilities?: () => Promise<DeviceCapabilities>;
  /**
   * The device's record of what the viewer chose (#88, design doc B2.5): the audio and subtitle language that carries from
   * one programme to the next, and the version remembered per item. Read, never written, when a stream is described; a
   * read that fails is no choices. Without it the server's own defaults play.
   */
  readonly tracks?: TrackChoiceStore;
}

/** The longest the confirming call may take: the transport has its own timeout, but a platform fetch may not honour it. */
export const CONFIRM_LIMIT_MS = 20_000;
/** How long a "valid" answer is trusted: a later 403 inside it is a refusal of an item, and asks nothing. */
export const VALID_FOR_MS = 45_000;

/** What a describe leaves of the screen's deadline for its own answer to arrive. */
const CHECK_MARGIN_MS = 2_000;

/** What the confirming call found of a session a 403 put in doubt. */
type SessionCheck = "expired" | "valid" | "unknown";

/** What a confirming token call may answer for the session to be taken as refused (the Fire's rule: 401 or 403). */
const REFUSED_KINDS: ReadonlySet<MediaServerError["kind"]> = new Set([
  "SessionExpired",
  "HttpUnauthorized",
  "HttpForbidden",
]);

/** The status an over-cap answer is handed to the player as (Content Too Large): a client error, so never retried. */
const TOO_LARGE_STATUS = 413;

/** What a server error with no more in it is handed to the player as: a 5xx, so Shaka retries it as it did and the engine sees a status. */
const SERVER_ERROR_STATUS = 500;

const NOT_OK_STATUS: ReadonlyMap<MediaServerError["kind"], number> = new Map([
  ["NotFound", 404],
  ["SessionExpired", 401],
  ["HttpForbidden", 403],
  ["HttpUnauthorized", 401],
]);

/** How many of a stream's segments `feed:ms` times (the first is usually the init segment, see `markOf`). */
const TIMED_SEGMENTS = 3;

/**
 * The fixed word `feed:ms` names a request by, from how many this stream has asked for already (counted here): the first
 * playlist is the master, any other a media playlist; the first segments are `seg1`, `seg2`, `seg3` (the init segment is
 * usually `seg1`: its size, in the `feed:segment` line beside it, says so; Shaka's plugin is not told which is which).
 * Null for a segment after those: not timed.
 */
function markOf(
  playlist: boolean,
  asked: { playlists: number; segments: number },
): string | null {
  if (playlist) return asked.playlists++ === 0 ? "master" : "media";
  asked.segments += 1;
  return asked.segments <= TIMED_SEGMENTS ? `seg${asked.segments}` : null;
}

function bufferOf(bytes: Uint8Array): ArrayBuffer {
  return bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
    ? (bytes.buffer as ArrayBuffer)
    : (bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer);
}

/** Thrown for a failure with no HTTP answer in it; the player turns any throw into a fixed "network" failure. */
class NoAnswer extends Error {
  constructor() {
    super("No answer.");
    this.name = "NoAnswer";
  }
}

/**
 * The subtitle to show over the picture (#88) as a separate WebVTT file: the carried choice when there is one, else the
 * server's own default, as the reference shows it until the viewer picks another. Only a text track the server delivers
 * separately has a URL (`HlsUrls.subtitle`, built from ids, never from a URL the server sent); any other (none, off,
 * embedded, a picture subtitle the transcode burns in) adds nothing here.
 */
function subtitleFor(
  urls: HlsUrls,
  source: MediaSource,
  carried: SubtitleCarry,
  chosen: boolean,
): { readonly subtitle?: TextSubtitle; readonly burnIn?: number } {
  if (carried.kind === "off") return {};
  const wanted =
    carried.kind === "track" ? carried.index : source.defaultSubtitleIndex;
  const stream = source.streams.find(
    (s) => s.kind === "SUBTITLE" && s.index === wanted,
  );
  if (stream === undefined) return {};
  const shown = textSubtitle(urls, source, stream);
  // A track the viewer chose that cannot be a separate file (a picture one, or one inside the stream) is burned in by the
  // transcode instead; a carried or default one that cannot is shown as nothing, as before.
  if (chosen && shown.subtitle === undefined) return { burnIn: stream.index };
  return shown;
}

function textSubtitle(
  urls: HlsUrls,
  source: MediaSource,
  stream: MediaStreamInfo,
): { readonly subtitle?: TextSubtitle } {
  const url = urls.subtitle(source.id, stream);
  // The language is server text: only its canonical ISO code goes to the player (anything else is none).
  return url === null
    ? {}
    : {
        subtitle: { url, language: LanguageCodes.canonical(stream.language) },
      };
}

/** The programme on air: what plays, for the item it belongs to and the session that asked for it. */
interface Programme extends PlayingProgramme {
  readonly item: ItemId;
  readonly session: Session;
  readonly route: PlaybackRoute;
}

/** One look-ahead request in flight: `live` is false once it was given up. */
interface Ask {
  live: boolean;
  /** The programme after the one on, not a neighbour channel: outside the neighbours' bound. */
  readonly nextUp: boolean;
  /** Cuts the byte warm-up's requests in flight, once the look-ahead has a target; the look-ahead's own limit calls it. */
  stopWarm?: () => void;
}

/** A target described ahead: the answer and what it is for, never a session. */
interface Prepared {
  readonly item: string;
  readonly key: number;
  readonly forced: boolean;
  readonly info: PlaybackInfo;
  /** What the byte warm-up kept, by URL (normal form); handed to the stream's fetch when a tune uses this target. */
  readonly bytes: Map<string, Uint8Array>;
  /** Ends the byte warm-up's requests (not yet sent: never sent; in flight: cut) when this target is dropped or used. */
  readonly abort: AbortController;
  /** A tune took this target: its PlaySession is the stream's now, so it is never stopped as an orphan. */
  taken: boolean;
  /** How many byte requests of the warm-up are in flight (for the debug trace: what an abort had to cut). */
  flying: number;
  readonly ask: Ask;
  readonly until: number;
  readonly timer: ReturnType<typeof setTimeout>;
}

export class ServerPlaybackSource implements PlaybackSource {
  private lastEncoding: {
    readonly session: Session;
    readonly playSession: PlaySessionId;
  } | null = null;

  // Counts describes and releases, however a describe ends. A describe that finds the count moved on was overtaken (by a
  // newer describe or a release): its transcode is stopped there and then, as the one slot above holds only the last (#168).
  private epoch = 0;

  private expiredSignalled = false;

  // A confirming library call is in flight: a burst of 403s asks once.
  private confirming: {
    readonly session: Session;
    readonly verdict: Promise<SessionCheck>;
  } | null = null;

  // The session the last confirm found valid, and when (on `now`'s clock).
  private validFor: Session | null = null;
  private validAt = 0;

  private now(): number {
    return (this.options.now ?? monotonicMs)();
  }

  // Ends the confirm in flight as unknown (a release), or null.
  private cancelConfirm: (() => void) | null = null;

  // What plays now, for the pickers (#88): set when a describe completes, none while one is in flight or after a release.
  private programme: Programme | null = null;

  // What the viewer chose for the programme on air (#88), for the next describe of this item (see `ProgrammeChoice`). A
  // release does not end it (the programme is still on: the app came back from the background, a stream failed and is
  // tried again); a describe of another item or session does.
  private chosen: ProgrammeChoice | null = null;

  /** The pickers' side (#88): what plays now, and choosing a row. */
  readonly tracks: TrackChoosing = {
    playing: () => this.playingNow(),
    choose: (choice) => this.chooseNow(choice),
  };

  /**
   * `currentSession` is asked for the session at every call, so a sign-out is seen at once: a fetch after it gets nothing
   * and fails. It must return the one held `Session` object, the same reference every time until a sign-out (the holder
   * does): the source compares sessions by reference, and a getter that returned copies would see no session at all.
   */
  constructor(
    private readonly media: ServerMedia,
    private readonly currentSession: () => Session | null,
    private readonly options: ServerPlaybackOptions = {},
  ) {}

  /**
   * The copy of `id` failed on the player (a player or decode error) or with a plain 500 (a missing file), and the fallback ran: never a
   * timeout, a refusal, another 5xx or a network failure. Its next tunes
   * and seeks, in this run and for this sign-in, are transcodes at once. `sessionKey` is the key the stream was described under
   * (`PlaybackTarget.sessionKey`): a failure that arrives after the user changed or signed out is ignored. In memory only, keyed by
   * the item id and nothing else (a short id: a longer string is ignored), at most `MAX_FAILED_COPIES` (the oldest remembered is
   * forgotten first), and forgotten on a sign-out or another sign-in. The source holds no session for it, only a number.
   */
  rememberFailedCopy(id: string, sessionKey: number | undefined): void {
    if (!(this.options.rememberFailedCopies ?? REMEMBER_FAILED_COPIES)) return;
    const session = this.currentSession();
    // None signed in: nothing is kept, and what was is forgotten.
    if (session === null) return this.forgetFailedCopies();
    if (sessionKey === undefined || sessionKey !== keyOfSession(session))
      return;
    if (id.length > MAX_ITEM_ID_CHARS) return;
    let item: ItemId;
    try {
      item = itemId(id);
    } catch {
      return;
    }
    const failed = this.copiesFailedFor(session);
    failed.delete(item.value);
    failed.add(item.value);
    for (const oldest of failed) {
      if (failed.size <= MAX_FAILED_COPIES) break;
      failed.delete(oldest);
    }
  }

  /** Forgets every failed copy: the sign-out path calls it, and a describe or a remember that finds no session does the same. */
  forgetFailedCopies(): void {
    this.failedCopies = new Set<string>();
    this.failedCopiesKey = null;
    // A sign-out also ends the look-ahead (the server cannot be told: the session is gone by now; it reaps its own).
    this.endLookAhead();
    this.dropPrepared(() => true);
  }

  /**
   * Describes `id` ahead of a tune to it (a look-ahead): PlaybackInfo, and for the next programme (`nextUp`) or a warmed neighbour a
   * copy's first bytes; no player. Kept for the next `describe` of that
   * item under this sign-in, for `lifetimeMs` from now (at most the lead and its slack for `nextUp`, which is
   * outside `MAX_PREPARED`). Silent:
   * a failure, or a look-ahead overtaken by a tune, a release or a sign-out, is dropped and never reaches the screen. At most
   * `MAX_PREPARED` are kept (the oldest goes first); every one dropped has its PlaySession stopped; a tune uses one and drops the rest.
   * The failed-copy memory wins (a remembered item is prepared as a transcode). Holds no session: a sign-in number and the answer.
   */
  prepare(
    id: string,
    lifetimeMs: number,
    warmBytes = false,
    nextUp = false,
  ): void {
    if (!(this.options.warmNeighbours ?? WARM_NEIGHBOURS)) return;
    const session = this.currentSession();
    if (
      session === null ||
      !(lifetimeMs > 0) ||
      id.length > MAX_ITEM_ID_CHARS
    ) {
      return;
    }
    let item: ItemId;
    try {
      item = itemId(id);
    } catch {
      return;
    }
    const key = keyOfSession(session);
    const forced = this.forcedFor(
      session,
      item,
      !(this.options.ladder ?? !FORCE_TRANSCODE),
    );
    const flight = `${key}:${item.value}:${forced}`;
    // One programme ahead at a time, and a neighbour's shorter-lived answer for the same item does not stand in for it.
    if (nextUp) {
      // One already landed for this item is kept: asking again would stop its PlaySession close to the cut.
      const held = this.prepared.some(
        (p) =>
          p.ask.nextUp &&
          p.key === key &&
          p.item === item.value &&
          p.forced === forced,
      );
      if (held) return;
      this.dropPrepared((p) => p.ask.nextUp || p.item === item.value);
    }
    if (
      this.askingAhead.has(flight) ||
      this.prepared.some(
        (p) => p.key === key && p.item === item.value && p.forced === forced,
      )
    ) {
      return;
    }
    // A look-ahead for this item made under the other flavour is stale (the memory changed): dropped.
    this.dropPrepared((p) => p.item === item.value);
    // Answers already landed AND requests still in flight count toward the bound: the oldest landed one makes room; if the room is
    // taken by requests in flight, no new one is made.
    if (!nextUp) {
      const asking = (): number =>
        [...this.askingAhead.values()].filter((a) => !a.nextUp).length;
      this.makeRoom(MAX_PREPARED - asking());
      if (this.neighbours().length + asking() >= MAX_PREPARED) return;
    }
    const ask: Ask = { live: true, nextUp };
    this.askingAhead.set(flight, ask);
    const done = (): void => {
      if (this.askingAhead.get(flight) === ask) this.askingAhead.delete(flight);
    };
    // The request is given up after its limit: the item is free to be asked again, and a late answer is stopped when it lands.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        // Only an ask still live: one already ended (a tune, a release) has had its warm requests cut by that.
        const wasLive = ask.live;
        ask.live = false;
        // A warm request still in flight is cut here too (the target itself stays until its lifetime or a tune).
        if (wasLive) ask.stopWarm?.();
        resolve();
      }, PREPARE_LIMIT_MS);
    });
    Promise.race([
      this.askAhead(
        session,
        item,
        key,
        forced,
        this.now() +
          (nextUp
            ? Math.min(lifetimeMs, PRE_RESOLVE_LEAD_MS + PRE_RESOLVE_SLACK_MS)
            : lifetimeMs),
        this.prepareEpoch,
        ask,
        warmBytes,
      ),
      limit,
    ]).then(
      () => {
        clearTimeout(timer);
        done();
      },
      () => {
        clearTimeout(timer);
        done();
      },
    );
  }

  private prepared: Prepared[] = [];

  private neighbours(): Prepared[] {
    return this.prepared.filter((p) => !p.ask.nextUp);
  }

  /** Drops the oldest neighbours' targets until fewer than `bound` are kept. */
  private makeRoom(bound: number): void {
    while (this.neighbours().length > 0 && this.neighbours().length >= bound) {
      const oldest = this.neighbours()[0];
      this.dropPrepared((p) => p === oldest);
    }
  }

  // Bumped by every tune, release and sign-out: a look-ahead that lands after one is dropped.
  private prepareEpoch = 0;

  /**
   * Ends every look-ahead still in flight (a tune, a release or a sign-out): the epoch moves on, each is marked not live (a request not
   * yet sent is not sent; an answer that lands is stopped, not kept) and none counts toward the bound any more.
   */
  private endLookAhead(keepNextUp = false): void {
    // The epoch stays when the next programme's request is kept: the neighbours' are ended by their own mark.
    if (!keepNextUp) this.prepareEpoch++;
    for (const [flight, ask] of this.askingAhead) {
      if (keepNextUp && ask.nextUp) continue;
      ask.live = false;
      this.askingAhead.delete(flight);
    }
  }

  private readonly askingAhead = new Map<string, Ask>();

  private async askAhead(
    session: Session,
    item: ItemId,
    key: number,
    forced: boolean,
    // When the answer is let go: counted from the ask, so it is the block's end however long the answer took.
    until: number,
    epoch: number,
    ask: Ask,
    warmBytes: boolean,
  ): Promise<void> {
    let answer: ServerResult<PlaybackInfo>;
    let capabilities: DeviceCapabilities;
    try {
      capabilities = await (this.options.capabilities?.() ??
        Promise.resolve(FALLBACK_CAPABILITIES));
      // Ended or given up while the capabilities were read: no request is made.
      if (epoch !== this.prepareEpoch || !ask.live) return;
      answer = await this.media.playbackInfo(
        session,
        item,
        playbackRequest(capabilities, 0n, null, null, forced),
      );
    } catch {
      return;
    }
    // Whatever the answer says (an expired session, a refusal, no stream) is the next real describe's to find out: nothing here signs out.
    if (answer.kind !== "ok") return;
    const info = answer.value;
    const current = this.currentSession();
    if (
      !ask.live ||
      epoch !== this.prepareEpoch ||
      current === null ||
      keyOfSession(current) !== key
    ) {
      // Stopped only while `session` is still the current one (`stop` checks): one orphaned by a sign-in change or a sign-out is left to
      // the server's idle reaper (its token is not used afterwards).
      if (info.playSessionId !== null) this.stop(session, info.playSessionId);
      return;
    }
    // The bound again, at landing: answers that landed meanwhile may have filled it; the oldest goes (its PlaySession stopped) first.
    if (!ask.nextUp) this.makeRoom(MAX_PREPARED);
    const entry: Prepared = {
      item: item.value,
      key,
      forced,
      info,
      bytes: new Map<string, Uint8Array>(),
      abort: new AbortController(),
      taken: false,
      flying: 0,
      ask,
      until,
      timer: setTimeout(
        () => {
          this.dropPrepared((p) => p === entry, "expiry");
        },
        Math.max(0, until - this.now()),
      ),
    };
    this.prepared.push(entry);
    ask.stopWarm = () => {
      // Debug builds only: the look-ahead's limit cuts the warm requests in flight (how many, a whole number).
      if (entry.flying > 0) trace("warm:abort", "limit", entry.flying);
      entry.abort.abort();
    };
    // The next programme's first bytes are kept always: it is going to be watched. A neighbour's only behind the switch.
    if (
      ask.nextUp ||
      (warmBytes && (this.options.warmNeighbourBytes ?? WARM_NEIGHBOUR_BYTES))
    ) {
      await this.warmBytesOf(session, item, entry, capabilities, forced, epoch);
    }
  }

  /**
   * Keeps a neighbour's or the next programme's first bytes with its target: the master, the first variant's media playlist, its init segment and its first
   * segment, fetched in that order through `authorizedBytes` (which checks the origin and the item's path of every URL itself), within
   * `WARM_BYTES_CAP` in all. Only for a copy; it stops the moment the look-ahead is ended or the target is gone. Silent: whatever goes
   * wrong keeps what was fetched so far and says nothing, and nothing here signs anybody out.
   */
  private async warmBytesOf(
    session: Session,
    item: ItemId,
    entry: Prepared,
    capabilities: DeviceCapabilities,
    forced: boolean,
    epoch: number,
  ): Promise<void> {
    try {
      const choices = await this.readChoices(session, item);
      const plan = this.planStream(
        session,
        entry.info,
        capabilities,
        choices,
        forced,
        undefined,
        null,
      );
      // Never a transcode ahead: not for a neighbour the viewer may never watch, nor a second encode beside the one playing.
      if (plan === null || plan.route !== "stream") return;
      let left = WARM_BYTES_CAP;
      // Also the SAME session: a direct sign-in change does not move the epoch, and the old token must send nothing more.
      const wanted = (): boolean =>
        entry.ask.live &&
        epoch === this.prepareEpoch &&
        this.prepared.includes(entry) &&
        this.currentSession() === session;
      const keep = async (
        url: string,
        maxBytes: number,
        piece: "master" | "media" | "init" | "segment",
      ): Promise<Uint8Array | null> => {
        if (!wanted() || left <= 0) return null;
        // Debug builds only: which piece this request is (a fixed word), so a failed one can be named.
        trace("warm:piece", piece);
        const sentAt = this.now();
        entry.flying++;
        let answer: ServerResult<Uint8Array>;
        try {
          answer = await this.media.authorizedBytes(session, url, {
            item,
            maxBytes: Math.min(maxBytes, left),
            signal: entry.abort.signal,
          });
        } catch (e) {
          // Debug builds only: the call threw (the outer handler keeps what was fetched and ends the warm-up, as before).
          trace("warm:settled", "threw", Math.round(this.now() - sentAt));
          throw e;
        } finally {
          entry.flying--;
        }
        // Debug builds only: how a warm request ended and how long it took in whole ms, to show on the stick whether an abort made it end at
        // once. A fixed word: aborted (our signal had fired), done, timeout (the transport's own) or failed (any other failure).
        trace(
          "warm:settled",
          entry.abort.signal.aborted
            ? "aborted"
            : answer.kind === "ok"
              ? "done"
              : answer.error.kind === "Timeout"
                ? "timeout"
                : "failed",
          Math.round(this.now() - sentAt),
        );
        if (!wanted()) {
          // Dropped while the request was out: the server may have started the neighbour's remux for it (the cut is only as good as
          // the transport's), so the PlaySession is stopped again, unless a tune took it (then it is the stream's).
          if (!entry.taken && entry.info.playSessionId !== null) {
            this.stop(session, entry.info.playSessionId);
          }
          return null;
        }
        if (answer.kind !== "ok") return null;
        if (answer.value.byteLength > left) return null;
        left -= answer.value.byteLength;
        entry.bytes.set(cacheKeyOf(url), answer.value);
        // Debug builds only: a piece was kept (a fixed word and its size in whole bytes).
        trace("feed:warm", "kept", answer.value.byteLength);
        if (__DEV__) {
          traceWarmMemory("keep", this.keptBytes(), this.prepared.length);
        }
        return answer.value;
      };
      const master = await keep(plan.playlistUrl, MAX_MASTER_BYTES, "master");
      const masterText = master === null ? null : decodeUtf8Strict(master);
      const variant = masterText === null ? null : variantOf(masterText);
      const mediaUrl =
        variant === null ? null : resolveUri(variant.uri, plan.playlistUrl);
      if (variant === null || mediaUrl === null) return;
      const media = await keep(mediaUrl, MAX_MEDIA_BYTES, "media");
      const mediaText = media === null ? null : decodeUtf8Strict(media);
      if (mediaText === null) return;
      const { init, firstSegment, targetSeconds } = mediaUrisOf(mediaText);
      for (const reference of [init, firstSegment]) {
        if (reference === null) continue;
        // The first segment is skipped when its likely size (bits per second times seconds, over eight) is more than is left of the
        // cap: it would be downloaded in full only to be thrown away, since the cap bounds what is KEPT.
        if (
          reference === firstSegment &&
          variant.bandwidth !== null &&
          targetSeconds !== null &&
          (variant.bandwidth * targetSeconds) / 8 > left
        ) {
          continue;
        }
        const url = resolveUri(reference, mediaUrl);
        if (url === null) continue;
        // The trace word only; the skip above is decided by the reference, as before.
        await keep(
          url,
          WARM_BYTES_CAP,
          reference === firstSegment ? "segment" : "init",
        );
      }
    } catch {
      // Silent: a failed warm-up is a normal fetch later.
    }
  }

  /** The bytes the warm-up holds in all: every prepared target's kept bytes. */
  private keptBytes(): number {
    let total = 0;
    for (const p of this.prepared) {
      for (const piece of p.bytes.values()) total += piece.byteLength;
    }
    return total;
  }

  /** Drops the prepared targets `which` picks: their timers end and their PlaySessions are stopped. */
  private dropPrepared(
    which: (p: Prepared) => boolean,
    why: "drop" | "expiry" = "drop",
  ): void {
    const dropped = this.prepared.filter(which);
    // Debug builds only: what the warm-up holds, every target about to be dropped included, counted once BEFORE the list is cut (only when a
    // dropped target held some). The sums are not evaluated outside a debug build.
    if (__DEV__ && dropped.some((p) => p.bytes.size > 0)) {
      traceWarmMemory("drop", this.keptBytes(), this.prepared.length);
    }
    this.prepared = this.prepared.filter((p) => !which(p));
    for (const p of dropped) this.stopPrepared(p, why);
  }

  private stopPrepared(p: Prepared, why: "drop" | "expiry" = "drop"): void {
    clearTimeout(p.timer);
    // Debug builds only: the drop aborts the warm requests in flight (how many, a whole number).
    if (p.flying > 0) trace("warm:abort", why, p.flying);
    p.abort.abort();
    p.bytes.clear();
    const current = this.currentSession();
    // The server is told only with the sign-in it was made under (its token is not used for another, nor after a sign-out): a
    // PlaySession orphaned by a sign-in change is left to the server's idle reaper.
    if (
      current !== null &&
      keyOfSession(current) === p.key &&
      p.info.playSessionId !== null
    ) {
      this.stop(current, p.info.playSessionId);
    }
  }

  /** The prepared PlaybackInfo for `item` under `session`'s sign-in and this flavour, or null; every other target is dropped (a tune). */
  private takePrepared(
    session: Session,
    item: ItemId,
    forced: boolean,
  ): Prepared | null {
    this.endLookAhead();
    const key = keyOfSession(session);
    const now = this.now();
    const hit =
      this.prepared.find(
        (p) =>
          p.key === key &&
          p.item === item.value &&
          p.forced === forced &&
          now < p.until,
      ) ?? null;
    if (hit !== null) {
      clearTimeout(hit.timer);
      // Used: the stream's fetch gets the bytes already kept; what the warm-up still has in flight is cut.
      hit.taken = true;
      // Debug builds only: what the warm-up holds as a tune takes this target (its bytes go to the stream's fetch; only a target that held some).
      if (__DEV__ && hit.bytes.size > 0) {
        traceWarmMemory("take", this.keptBytes(), this.prepared.length);
      }
      // Debug builds only: a tune took the target and ends its warm requests in flight.
      if (hit.flying > 0) trace("warm:abort", "take", hit.flying);
      hit.abort.abort();
    }
    this.dropPrepared((p) => p !== hit);
    this.prepared = [];
    return hit;
  }

  /** Whether `item` is a transcode from the first request: the ladder is off, it was asked, or its copy failed before (#337). */
  private forcedFor(session: Session, item: ItemId, asked: boolean): boolean {
    if (asked) return true;
    return (
      (this.options.rememberFailedCopies ?? REMEMBER_FAILED_COPIES) &&
      this.copiesFailedFor(session).has(item.value)
    );
  }

  private failedCopies = new Set<string>();

  // The sign-in the failed copies belong to, as a number (never the session).
  private failedCopiesKey: number | null = null;

  /** The failed copies of `session`'s sign-in: another sign-in starts from none. */
  private copiesFailedFor(session: Session): Set<string> {
    const key = keyOfSession(session);
    if (this.failedCopiesKey !== key) {
      this.failedCopies = new Set<string>();
      this.failedCopiesKey = key;
    }
    return this.failedCopies;
  }

  async describe(
    id: string,
    offsetMs: number,
    options: DescribeOptions = {},
  ): Promise<PlaybackTarget> {
    // Re-encoded unless the ladder is on, and whenever the caller asks (the fallback of a tune whose copy failed).
    const ladderOn = this.options.ladder ?? !FORCE_TRANSCODE;
    let forceTranscode = !ladderOn || options.forceTranscode === true;
    // When this describe began, for `tune:ms` (the clock is read in release builds too; only the trace is for debug builds).
    const began = this.now();
    // Every describe overtakes the one before it, whatever it ends with: the last stream's transcode is stopped now.
    this.stopPrevious();
    const mine = ++this.epoch;
    this.programme = null;
    const session = this.currentSession();
    if (session === null) {
      this.forgetFailedCopies();
      return { kind: "none", reason: "noSession" };
    }
    let item: ItemId;
    try {
      item = itemId(id);
    } catch {
      return { kind: "none", reason: "noStream" };
    }
    // An item whose copy failed in this run, for this session, goes straight to a transcode: no copy is asked for.
    forceTranscode = this.forcedFor(session, item, forceTranscode);
    // A choice ends with its item (the next programme gets the language) and with its session.
    if (
      this.chosen !== null &&
      (!sameSession(this.chosen.session, session) ||
        this.chosen.item.value !== item.value)
    ) {
      this.chosen = null;
    }
    const capabilities = await (this.options.capabilities?.() ??
      Promise.resolve(FALLBACK_CAPABILITIES));
    // Overtaken while the capabilities were read: no playback request is made, so no transcode is started.
    if (this.epoch !== mine) return { kind: "none", reason: "noStream" };
    // What the viewer chose before (#88): read before the server is asked, so a describe overtaken while it is read starts
    // no transcode.
    const choices = await this.readChoices(session, item);
    if (this.epoch !== mine) return { kind: "none", reason: "noStream" };
    if (this.currentSession() !== session) {
      return { kind: "none", reason: "noSession" };
    }
    // No start: the playlist covers the whole item and the server rejects a start position on segment requests (ADR-0016),
    // so the player starts at the offset itself (Shaka's load takes the start time).
    const askedAt = this.now();
    // The look-ahead answer for this item, if one is ready (and every other is dropped, as on any tune), else the server is asked.
    const prepared = this.takePrepared(session, item, forceTranscode);
    const ahead = prepared === null ? null : prepared.info;
    // Debug builds only: whether the look-ahead had it.
    trace("tune:prepared", ahead === null ? "miss" : "hit");
    const info: ServerResult<PlaybackInfo> =
      ahead !== null
        ? ok(ahead)
        : await this.media.playbackInfo(
            session,
            item,
            playbackRequest(capabilities, 0n, null, null, forceTranscode),
          );
    // The server's answer to the playback request, in whole ms: the server's and the tunnel's time, apart from the rest of the
    // describe's (the app's), which `tune:ms describe` adds up. Debug builds print it.
    trace("tune:ms", "info", Math.round(this.now() - askedAt));
    if (info.kind !== "ok") {
      if (info.error.kind === "SessionExpired") {
        this.expiredFor(session);
        return { kind: "none", reason: "refused" };
      }
      // A 403 with the session still good is this item's own (a rating limit, no right to play it): a dead tune.
      if (
        info.error.kind === "HttpForbidden" &&
        (await this.sessionCheckInTime(session, began)) !== "valid"
      ) {
        return { kind: "none", reason: "refused" };
      }
      return { kind: "none", reason: "noStream" };
    }
    // The answer came back after a sign-out: nothing from it is used.
    if (this.currentSession() !== session) {
      return { kind: "none", reason: "noSession" };
    }
    const { sources, playSessionId } = info.value;
    // Overtaken while the server answered: the transcode it just started is stopped now, as nothing will play it.
    if (this.epoch !== mine) {
      if (playSessionId !== null) this.stop(session, playSessionId);
      return { kind: "none", reason: "noStream" };
    }
    const plan = this.planStream(
      session,
      info.value,
      capabilities,
      choices,
      forceTranscode,
      options.sourceId,
      this.chosen,
    );
    if (plan === null) {
      // No stream in it: the PlaySession the answer carries (a look-ahead's too) is stopped, nothing will play it.
      if (playSessionId !== null) this.stop(session, playSessionId);
      return { kind: "none", reason: "noStream" };
    }
    const { source, carried, shown, route, playlistUrl } = plan;
    if (playSessionId !== null) {
      this.lastEncoding = { session, playSession: playSessionId };
    }
    // Debug builds only: the route that runs.
    trace("play:route", route);
    // Debug builds only: the limits the stream was asked for (whole numbers of six named parameters; nothing else of the URL).
    for (const [word, n] of limitsOf(playlistUrl)) {
      trace("play:limits", word, n);
    }
    this.programme = {
      item,
      session,
      sources,
      source,
      audioIndex: carried.tracks.audioIndex,
      // What is on the picture: a carried or default track that cannot be shown (a picture or an in-stream one) shows
      // nothing, so the pickers read it as off, not as a row that is selected and invisible.
      subtitle:
        carried.tracks.subtitles.kind === "off" ||
        shown.subtitle !== undefined ||
        shown.burnIn !== undefined
          ? carried.tracks.subtitles
          : { kind: "off" },
      route,
    };
    // The whole describe, in whole ms (debug builds print it) (the capabilities, the choices, the playback request and the build).
    trace("tune:ms", "describe", Math.round(this.now() - began));
    return {
      kind: "hlsMse",
      // Which sign-in this stream was described under (a number, not the session): a failure of its copy is remembered only if that
      // sign-in is still the current one.
      sessionKey: keyOfSession(session),
      playlistUrl,
      headers: {},
      fetch: this.fetchFor(
        session,
        info.value.itemId,
        prepared === null ? null : prepared.bytes,
      ),
      startOffsetMs: Math.max(0, offsetMs),
      ...(shown.subtitle === undefined ? {} : { subtitle: shown.subtitle }),
      ...(route === "stream" ? { route, pin: source.id.value } : { route }),
      report: {
        sourceId: source.id,
        playSessionId,
        playMethod: route === "stream" ? "DirectStream" : "Transcode",
        runtime: source.runtime === null ? null : Number(source.runtime),
      },
    };
  }

  /**
   * What a stream would be for `info` (no side effects, so a look-ahead can ask the same question a tune does): the version (the
   * failed one pinned by `sourceId`, then the viewer's choice for this programme, then the remembered one, then a transcodable one),
   * the carried tracks, the subtitle, THE route (one `routeOf` result, for the request, the URL, the report and the pickers' label)
   * and the playlist URL. Null when the answer offers no source.
   */
  private planStream(
    session: Session,
    info: PlaybackInfo,
    capabilities: DeviceCapabilities,
    choices: {
      readonly preferences: TrackPreferences;
      readonly version: MediaSourceId | null;
    },
    forceTranscode: boolean,
    sourceId: string | undefined,
    choice: ProgrammeChoice | null,
  ): {
    readonly source: MediaSource;
    readonly carried: ReturnType<typeof withChoice>;
    readonly shown: ReturnType<typeof subtitleFor>;
    readonly route: PlaybackRoute;
    readonly playlistUrl: string;
  } | null {
    const { sources, playSessionId } = info;
    // The remembered version, while the item still offers it (silently the server's default otherwise).
    // The version the viewer chose for this programme comes first, then the remembered one.
    const remembered = TrackCarry.version(choices.version, sources);
    const source =
      // The version that just failed, while the item still offers it (the fallback plays the same one).
      sources.find((s) => sourceId !== undefined && s.id.value === sourceId) ??
      sources.find(
        (s) => choice !== null && s.id.value === choice.sourceId.value,
      ) ??
      sources.find(
        (s) => remembered !== null && s.id.value === remembered.value,
      ) ??
      sources.find((s) => s.supportsTranscoding) ??
      sources[0];
    if (source === undefined) return null;
    const carried = withChoice(
      TrackCarry.tracksFor(choices.preferences, source),
      choice !== null && choice.sourceId.value === source.id.value
        ? choice
        : null,
      source,
    );
    const urls = new HlsUrls(session.address, info.itemId, playSessionId);
    const shown = subtitleFor(
      urls,
      source,
      carried.tracks.subtitles,
      carried.subtitleChosen,
    );
    // ONE computed route for the request, the URL, the report and the pickers' label.
    const route = routeOf(source, {
      burnedIn: shown.burnIn !== undefined,
      forceTranscode,
      interlaced:
        (this.options.transcodeInterlaced ?? TRANSCODE_INTERLACED) &&
        videoInterlaced(source),
    });
    const playlistUrl = urls.hls(
      source,
      carried.tracks.audioIndex,
      shown.burnIn ?? null,
      capabilities,
      route === "transcode",
      {
        // Fragmented MP4 is the container measured to play through the media source (see hlsUrls.ts); the server serves it
        // (measured, Jellyfin 12.4).
        fragmentedMp4: true,
      },
    );
    return { source, carried, shown, route, playlistUrl };
  }

  /** The carried preferences and the item's remembered version for `session`'s user; none when there is no store or it fails. */
  private async readChoices(
    session: Session,
    item: ItemId,
  ): Promise<{
    readonly preferences: TrackPreferences;
    readonly version: MediaSourceId | null;
  }> {
    const store = this.options.tracks;
    const none = { preferences: trackPreferences(), version: null };
    if (store === undefined) return none;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const account = libraryAccount(session.server.id, session.userId);
      const read = Promise.all([
        store.preferences(account),
        store.version(account, item),
      ]).then(([preferences, version]) => ({ preferences, version }));
      // A read that never answers must not hold a tune: after the limit it is no choices.
      const limit = new Promise<typeof none>((resolve) => {
        timer = setTimeout(() => resolve(none), CHOICES_READ_LIMIT_MS);
      });
      return await Promise.race([read, limit]);
    } catch {
      // A store fault is no choices: the stream plays with the server's defaults. Nothing about it is logged.
      return none;
    } finally {
      clearTimeout(timer);
    }
  }

  /** The programme on air, while it is the signed-in session's (compared by what identifies a sign-in, not by object). */
  private programmeNow(): Programme | null {
    const now = this.programme;
    const current = this.currentSession();
    return now !== null && current !== null && sameSession(current, now.session)
      ? now
      : null;
  }

  private playingNow(): PlayingTracks | null {
    const now = this.programmeNow();
    if (now === null) return null;
    return {
      sources: now.sources,
      sourceId: now.source.id,
      audioIndex: now.audioIndex,
      subtitle: now.subtitle,
      transcoding: now.route === "transcode",
    };
  }

  private chooseNow(choice: TrackPickerChoice): Chosen {
    const idle: Chosen = {
      verdict: "busy",
      keep: () => Promise.resolve(true),
      revert: () => undefined,
    };
    const now = this.programmeNow();
    // Nothing is chosen on while a stream is being described or none plays: not a stale row.
    if (now === null) return idle;
    // Judged against what the programme is turning into: an earlier choice not yet played counts, so a revert is not lost.
    const own =
      this.chosen !== null &&
      sameSession(this.chosen.session, now.session) &&
      this.chosen.item.value === now.item.value
        ? this.chosen
        : null;
    const effective = effectiveOf(now, own);
    const verdict = judge(choice, effective);
    if (verdict !== "go") return { ...idle, verdict };
    // What is kept is what the stream is, never what the caller says it is.
    const exact = exactChoice(choice, effective.source);
    // From here on the next describe of this item plays it, and what the device keeps waits for the caller (`keep`): a choice that
    // does not play is not kept (Fire `Switching.kt`: `remember` runs only after the switch took).
    const base =
      own !== null && own.sourceId.value === effective.source.id.value
        ? own
        : {
            item: now.item,
            session: now.session,
            sourceId: effective.source.id,
          };
    const before = this.chosen;
    const applied = choiceOf(exact, base);
    this.chosen = applied;
    // Fire `neverCarries`: a commentary, forced or described track leaves nothing for the next programme.
    const stream =
      exact.kind === "audio" || exact.kind === "subtitle"
        ? effective.source.streams.find((s) => s.index === exact.index)
        : undefined;
    const carries = stream === undefined || !flagsOf(stream).neverCarries;
    let kept: Promise<boolean> | null = null;
    return {
      verdict: "applied",
      keep: () => (kept ??= this.keep(exact, carries, now.session, now.item)),
      revert: () => {
        if (this.chosen === applied) this.chosen = before;
      },
    };
  }

  /** Keeps what the choice carries to the next programme on the device; true when it did (or there was nothing to keep). */
  private async keep(
    choice: TrackPickerChoice,
    carries: boolean,
    session: Session,
    item: ItemId,
  ): Promise<boolean> {
    const store = this.options.tracks;
    if (store === undefined) return true;
    const account = libraryAccount(session.server.id, session.userId);
    let write: Promise<boolean> | null = null;
    try {
      if (choice.kind === "audio") {
        // Fire `planAudio`: a track with no language forgets the carried one (null), unless it never carries (commentary and the like).
        if (carries) write = store.saveAudioLanguage(account, choice.language);
      } else if (choice.kind === "subtitle") {
        // Fire `planSubtitles`: any track with a language that carries, a picture one too; one with no language leaves the stored choice.
        if (carries && choice.language !== null) {
          write = store.saveSubtitles(
            account,
            subtitlesOn(choice.language, choice.hearingImpaired),
          );
        }
      } else if (choice.kind === "subtitleOff") {
        write = store.saveSubtitles(account, SUBTITLES_OFF);
      } else if (choice.kind === "subtitleServerDefault") {
        write = store.saveSubtitles(account, null);
      } else {
        write = store.saveVersion(account, item, choice.sourceId);
      }
    } catch {
      return false;
    }
    if (write === null) return true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const limit = new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), CHOICE_SAVE_LIMIT_MS);
      });
      return await Promise.race([write.then((saved) => saved === true), limit]);
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  dropNextUp(): void {
    for (const [flight, ask] of this.askingAhead) {
      if (!ask.nextUp) continue;
      ask.live = false;
      ask.stopWarm?.();
      this.askingAhead.delete(flight);
    }
    this.dropPrepared((p) => p.ask.nextUp);
  }

  release(keepNextUp = false): void {
    this.programme = null;
    // A confirm still waiting ends as unknown: its timer goes, and a late answer signs nobody out.
    this.cancelConfirm?.();
    // A describe still in flight is overtaken by this: it stops its own transcode when it lands.
    this.epoch++;
    this.stopPrevious();
    // Nothing plays, so nothing is looked ahead for: the targets are dropped and their PlaySessions stopped.
    this.endLookAhead(keepNextUp);
    // A station break or an early end frees the player but keeps the programme asked for after it.
    this.dropPrepared((p) => !(keepNextUp && p.ask.nextUp));
  }

  /**
   * A 403 on the media path. The Fire ends the tune as SessionExpired on any 401 or 403 on a media load (ADR-0016 §4); a 401 on
   * a token call is already that here. A 403 can also refuse only THIS item for a session that is fine (a rating limit, no right
   * to play or transcode), and signing the viewer out for that would be wrong, so it is confirmed first with one cheap token call,
   * the library listing: the session is signed out only when that call is refused too (401 or 403). An answer, a server error or
   * no answer leaves it alone. Once at a time; and not for a session that is no longer the held one. A describe waits for
   * the verdict: a good session makes its 403 a `noStream` (a dead tune), anything else `refused`.
   */
  private confirmRefused(session: Session): Promise<SessionCheck> {
    if (this.expiredSignalled) return Promise.resolve("expired");
    // A request sent before a sign-out (or a newer sign-in) is none of this session's business: nothing is asked for it.
    if (this.currentSession() !== session) return Promise.resolve("unknown");
    if (this.confirming !== null) {
      return this.confirming.session === session
        ? this.confirming.verdict
        : Promise.resolve("unknown");
    }
    // Trusted only within VALID_FOR_MS after it was given, and never when the clock reads before that moment (a clock set
    // backwards, as after the boot of a stick, must not stretch the trust).
    const at = this.now();
    if (
      this.validFor === session &&
      at >= this.validAt &&
      at - this.validAt < VALID_FOR_MS
    ) {
      return Promise.resolve("valid");
    }
    let asked: ReturnType<NonNullable<ServerMedia["libraries"]>> | undefined;
    try {
      asked = this.media.libraries?.(session);
    } catch {
      return Promise.resolve("unknown");
    }
    if (asked === undefined) return Promise.resolve("unknown");
    let answered: (word: SessionCheck) => void = () => undefined;
    const verdict = new Promise<SessionCheck>((resolve) => {
      answered = resolve;
    });
    this.confirming = { session, verdict };
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = (word: SessionCheck): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      this.confirming = null;
      this.cancelConfirm = null;
      // Debug builds only: the verdict, in one word.
      trace("play:sessioncheck", word);
      // Remembered only while the session it was asked for is still the held one.
      if (word === "valid" && this.currentSession() === session) {
        this.validFor = session;
        this.validAt = this.now();
      }
      if (word === "expired" && this.currentSession() === session) {
        this.expired();
      }
      answered(word);
    };
    // A call that never settles is an unknown answer, and does not hold the next confirm off for good.
    timer = setTimeout(() => done("unknown"), CONFIRM_LIMIT_MS);
    this.cancelConfirm = () => done("unknown");
    asked.then(
      (answer) =>
        done(
          answer.kind === "ok"
            ? "valid"
            : REFUSED_KINDS.has(answer.error.kind)
              ? "expired"
              : "unknown",
        ),
      () => done("unknown"),
    );
    return verdict;
  }

  /**
   * The session check's verdict for a describe, or "unknown" when it is not in before the screen's describe deadline
   * (`DESCRIBE_TIMEOUT_MS`, which releases the source and so would end the check). The check itself runs on.
   */
  private sessionCheckInTime(
    session: Session,
    began: number,
  ): Promise<SessionCheck> {
    const wait =
      DESCRIBE_TIMEOUT_MS - CHECK_MARGIN_MS - Math.max(0, this.now() - began);
    const verdict = this.confirmRefused(session);
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve("unknown"), Math.max(0, wait));
      verdict.then((word) => {
        clearTimeout(timer);
        resolve(word);
      });
    });
  }

  // A refusal seen for `session` signs out only while it is still the held one: a late answer to a request sent before a sign-out
  // must not end a newer session.
  private expiredFor(session: Session): void {
    // A 401 seen at all says whatever was remembered as valid is not to be trusted.
    this.validFor = null;
    if (this.currentSession() === session) this.expired();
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
    if (last !== null) this.stop(last.session, last.playSession);
  }

  /** One transcode's stop: skipped when `session` is no longer the signed-in one, so its token is never used then. */
  private stop(session: Session, playSession: PlaySessionId): void {
    if (this.currentSession() !== session) return;
    try {
      this.media.stopEncoding(session, playSession).catch(() => {
        // Best effort: the server also reaps an idle transcode.
      });
    } catch {
      // Same.
    }
  }

  private fetchFor(
    bound: Session,
    item: ItemId,
    warm: Map<string, Uint8Array> | null,
  ): StreamFetch {
    // How many playlists and segments this stream has asked for, to name the ones `feed:ms` times (see `markOf`).
    const asked = { playlists: 0, segments: 0 };
    // The kept bytes answer only the stream's first requests: what is left unasked after `WARM_USE_MS` is let go.
    const warmUntil = this.now() + WARM_USE_MS;
    return async (url, init): Promise<StreamResponse> => {
      // Only the session this stream was described for: not a later one, and none after a sign-out.
      if (this.currentSession() !== bound) throw new NoAnswer();
      // The player says which requests are playlists (by Shaka's request type, not the URL), so they get the small cap.
      const playlist = init.playlist === true;
      const subtitle = !playlist && init.subtitle === true;
      const mark = subtitle ? null : markOf(playlist, asked);
      // The clock is read in release builds too (cheap); only the trace is for debug builds.
      const askedAt = this.now();
      // The server's and the tunnel's time for the request, in whole ms, whatever came of it (an answer, a failure or a throw).
      const time = (): void => {
        if (mark !== null)
          trace("feed:ms", mark, Math.round(this.now() - askedAt));
      };
      let answer: ServerResult<Uint8Array>;
      // The neighbour's kept bytes answer the same URL once (the warm-up fetched it with this very call); anything else is a normal fetch.
      if (warm != null && this.now() > warmUntil) warm.clear();
      // The same rule the authorised fetch applies (this origin, this item's own videos, no dot segment) comes first, so the kept
      // bytes answer only a URL that a normal fetch would have been allowed to send: the key's normal form hides a dot segment.
      const key = isUrlUnderItemVideos(bound.address, url, item)
        ? cacheKeyOf(url)
        : null;
      const kept = key === null ? undefined : warm?.get(key);
      if (kept !== undefined && key !== null) {
        warm?.delete(key);
        // Debug builds only: a request answered from the kept bytes.
        trace("feed:warm", "hit");
      }
      try {
        answer =
          kept !== undefined
            ? ok(kept)
            : await this.media.authorizedBytes(bound, url, {
                item,
                signal: init.signal,
                maxBytes: playlist
                  ? MAX_PLAYLIST_BYTES
                  : subtitle
                    ? MAX_SUBTITLE_BYTES
                    : undefined,
              });
      } catch (e) {
        time();
        trace(
          "feed:threw",
          e instanceof Error ? e.name.toLowerCase() : typeof e,
        );
        throw new NoAnswer();
      }
      time();
      const what = playlist ? "playlist" : subtitle ? "subtitle" : "segment";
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
        if (answer.error.kind === "SessionExpired") this.expiredFor(bound);
        else if (answer.error.kind === "HttpForbidden")
          this.confirmRefused(bound);
        // An answer past the size cap is a 413, not "no answer": the player retries a network failure (three tries, each reading
        // up to the cap again, with backoff) but not a 4xx, so the tune fails at once and gets its fallback or its slate.
        const status =
          answer.error.kind === "ServerError" &&
          answer.error.causes.includes(TOO_LARGE_CAUSE)
            ? TOO_LARGE_STATUS
            : (NOT_OK_STATUS.get(answer.error.kind) ??
              (answer.error.kind === "ServerError"
                ? SERVER_ERROR_STATUS
                : undefined));
        if (status === undefined) throw new NoAnswer();
        return {
          ok: false,
          status,
          arrayBuffer: () => Promise.reject(new NoAnswer()),
        };
      }
      const bytes = answer.value;
      return {
        ok: true,
        status: 200,
        arrayBuffer: () => Promise.resolve(bufferOf(bytes)),
      };
    };
  }
}
