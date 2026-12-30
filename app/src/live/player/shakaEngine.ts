// The engine that plays one tune with Shaka Player. The player controller switches over to it in a later step
// (#124, #127); nothing here knows about the controller.
//
// Shaka is written for a web page and Vega has no DOM, so the app points the names Shaka reads at the platform's
// implementations (shakaGlobals.ts) and, like Amazon's own integration, turns off the parts that do not fit here
// (the JavaScript in-band caption parsers). The rules in src/vendor/shaka/VENDOR.md ("Notes for the adapter") shape
// this file:
//  - Every Shaka promise is awaited inside a try/catch. An unhandled rejection would be printed whole by React
//    Native's own handler, and a `shaka.util.Error` carries request URIs, headers and response text in `data`.
//  - No Shaka error leaves this module as itself: `failureOf` reduces any thrown value, rejection or error event to
//    a kind and a numeric code, and nothing here reads `message`, `data` or `toString`.
//  - The media element is set before anything Shaka does, because Shaka's support probes ask
//    `document.createElement("video")` what it can play.
//
// Privacy: the only URL in play is the playlist's, and it is never put into an error. The fetch plugin
// (shakaFetch.ts) sends the app's own headers, and only to the playlist's origin.

import type shakaBundle from "../../vendor/shaka/shaka-player.hls";
import { trace } from "../../debugTrace";
import { quietPlatformLogs } from "./platformLogging";
import {
  installShakaGlobals,
  releaseShakaMediaElement,
  setShakaMediaElement,
} from "./shakaGlobals";
import {
  makeShakaFetch,
  type AbortableLike,
  type ShakaFailure,
  type ShakaSchemePlugin,
} from "./shakaFetch";
import type { StreamFetch } from "../streamFetch";
import type {
  EngineFailure,
  EngineSource,
  StreamEngine,
  TextSubtitle,
} from "./streamEngine";

/** The Shaka Player surface this engine uses. The vendored definitions are stricter than this engine needs. */
interface ShakaPlayerLike {
  attach(mediaElement: object): Promise<void>;
  configure(configuration: unknown): boolean;
  load(uri: string, startTime: number, mimeType: string): Promise<void>;
  addTextTrackAsync(
    uri: string,
    language: string,
    kind: string,
    mimeType: string,
  ): Promise<unknown>;
  selectTextTrack(track: unknown): void;
  setTextTrackVisibility(visible: boolean): void | Promise<void>;
  destroy(): Promise<void>;
  addEventListener(
    type: string,
    listener: (event: ShakaErrorEventLike) => void,
  ): void;
}

/** A Shaka event, as far as this engine reads one: an "error" event's `detail` is the `shaka.util.Error`. */
interface ShakaErrorEventLike {
  readonly detail?: unknown;
}

/** The part of `shaka.net.NetworkingEngine` this engine calls. */
interface NetworkingEngineLike {
  readonly PluginPriority: { readonly APPLICATION: number };
  registerScheme(
    scheme: string,
    plugin: unknown,
    priority: number,
    replace: boolean,
  ): void;
}

/** The vendored Shaka bundle, once loaded (see `shakaLib`). */
let loadedShaka: typeof shakaBundle | null = null;

/**
 * The vendored Shaka bundle, loaded on first use and only after the app's Shaka globals are in place. The bundle reads
 * `navigator.userAgent` (Amazon's Fire TV patch) and `document` while it loads, and Vega has neither until
 * `installShakaGlobals` sets them: a static import loaded it with this module, before any install, and the first tune
 * on the stick threw "Cannot read property 'includes' of undefined". The order is explicit here, so it does not
 * depend on Metro's inline requires.
 */
function shakaLib(): typeof shakaBundle {
  if (loadedShaka === null) {
    installShakaGlobals();
    // The bundle copies `shaka`'s members onto `exports` itself (no `default`), which is what the default import of
    // its type file stands for.
    loadedShaka =
      require("../../vendor/shaka/shaka-player.hls") as typeof shakaBundle;
  }
  return loadedShaka;
}

/** `shaka.net.NetworkingEngine`, narrowed to the calls this engine makes. */
function networkingEngine(): NetworkingEngineLike {
  return shakaLib().net.NetworkingEngine as unknown as NetworkingEngineLike;
}

/** The schemes Shaka is made to fetch through: every URI of the playlist goes through the app's own fetcher. */
const FETCH_SCHEMES = ["http", "https"] as const;

/** The separate subtitle files Jellyfin serves (`Stream.vtt`) are WebVTT. */
const SUBTITLE_MIME_TYPE = "text/vtt";

/** Vega's Shaka build plays HLS, and the playlist is served as HLS. */
const PLAYLIST_MIME_TYPE = "application/x-mpegurl";

/**
 * The configuration one tune runs with: Amazon's sample values. Text streaming and in-band caption detection are
 * off, and so are CMCD and DRM (VENDOR.md).
 */
export const SHAKA_CONFIG = {
  streaming: {
    lowLatencyMode: false,
    inaccurateManifestTolerance: 0,
    rebufferingGoal: 0.01,
    bufferingGoal: 10,
    bufferBehind: 10,
    alwaysStreamText: false,
    // A subtitle that fails to fetch or parse is not the stream's failure: the picture plays on without it (#88).
    ignoreTextStreamFailures: true,
    retryParameters: { maxAttempts: 3 },
    // A variant that fails is not set aside for another: the tune fails, rather than Shaka loading variant after
    // variant. (Adaptive switching can still load another variant's playlist; there are at most 4.)
    maxDisabledTime: 0,
  },
  manifest: {
    retryParameters: { maxAttempts: 3 },
    // What this app does not use, off so a playlist cannot make Shaka fetch or keep it: DRM and key information,
    // thumbnail (image) and I-frame streams. A failed playlist refresh is fatal rather than retried forever (the fetch
    // plugin also only lets on-demand playlists through, which Shaka never refreshes).
    ignoreDrmInfo: true,
    disableThumbnails: true,
    disableIFrames: true,
    // Shaka would otherwise copy a variant with SUPPLEMENTAL-CODECS, doubling what it keeps.
    ignoreSupplementalCodecs: true,
    raiseFatalErrorOnManifestUpdateRequestFailure: true,
    hls: {
      useSafariBehaviorForLive: false,
      disableClosedCaptionsDetection: true,
      // On. The server's HLS remux keeps the source's own timestamps (`-copyts`), so a copied video's fMP4 segments do not each
      // fill their 6 s slot, and without this the player's buffer had 0.4 to 5 s holes and skipped every few seconds on a
      // stick (IP Man and Abominable, direct stream). With it on, the same streams played in one contiguous buffer. Amazon
      // recommends it for HLS (Vega media player requirements, "Enforce Sequence Mode").
      sequenceMode: true,
      ignoreManifestProgramDateTime: true,
    },
  },
};

/**
 * How many of a tune's first segment requests (distinct URIs: a retry of one does not count; init segments are included, as the
 * plugin is not told which is which, and playlists and the subtitle file are not segments) fail the tune the moment the server answers one with an error, instead of waiting for
 * Shaka: it retries a server error (three attempts with backoff) and then raised nothing the app saw within the play
 * timeout (stick run 14, a deleted file). 0 turns it off, as before. The trade-off: one transient 5xx on a first segment now
 * goes to the tune's fallback or retry without Shaka's own retries. A 401, 403, 408 or 429, and a request that throws (no
 * answer, a timeout), are left to Shaka as ever. The window also closes once the picture plays.
 */
export const FAIL_FAST_SEGMENTS = 3;

/** The part of a media element the engine listens to; the platform's player has both, a test's stand-in may have neither. */
interface ListeningElement {
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

/** The statuses a first segment's failure leaves to Shaka: the session's (401, 403) and the transient ones (408, 429). */
const LEFT_TO_SHAKA = new Set([401, 403, 408, 429]);

/** True once the app's Shaka globals, polyfills and caption-parser settings are in place for this app run. */
let prepared = false;

/**
 * Reduces anything Shaka throws, rejects with, or hands an "error" event to, to a kind and a code. It reads only
 * `code` and `category`, and only when they are numbers: Shaka's error text (`message`, `data`, `toString`) holds
 * request URIs and headers, and must never be read, formatted or logged. The one exception is a BAD_HTTP_STATUS error's status:
 * a whole number at index 1 of its `data`, read by `readHttpStatus` and nothing else of it.
 */
export function failureOf(e: unknown): EngineFailure {
  const category = readNumber(e, "category");
  // Shaka's network and manifest categories are the stream's own failures; everything else is the player's. When the
  // bundle cannot load (it may be what failed), nothing can be a Shaka failure.
  let shaka: typeof shakaBundle | null = null;
  try {
    shaka = shakaLib();
  } catch {
    // Reduced below to a player failure; the throw itself is the caller's to report.
  }
  const stream =
    shaka !== null &&
    (category === shaka.util.Error.Category.NETWORK ||
      category === shaka.util.Error.Category.MANIFEST);
  const code = readNumber(e, "code");
  const failure = { kind: stream ? "stream" : "player", code } as const;
  // Fire's PlayerFailure reads the status of an HTTP error beside the code. Shaka's BAD_HTTP_STATUS carries it as the second
  // element of its data (the first is the request URI, which is never read).
  if (shaka !== null && code === shaka.util.Error.Code.BAD_HTTP_STATUS) {
    const httpStatus = readHttpStatus(e);
    if (httpStatus !== null) return { ...failure, httpStatus };
  }
  return failure;
}

/** The status at index 1 of a bad-status error's data, as a whole number from 100 to 599; null for anything else. Reads that element and no other. */
function readHttpStatus(value: unknown): number | null {
  if (typeof value !== "object" || value === null) return null;
  try {
    const data = (value as Record<string, unknown>).data;
    if (!Array.isArray(data)) return null;
    const status: unknown = data[1];
    return typeof status === "number" &&
      Number.isInteger(status) &&
      status >= 100 &&
      status <= 599
      ? status
      : null;
  } catch {
    return null;
  }
}

/**
 * Builds the error the fetch plugin rejects with. Only the shape of the failure is carried: no URL, no header, no
 * text the server said. `shaka.util.Error` does not extend `Error`, so it is handed back as one.
 */
export function shakaErrorFor(failure: ShakaFailure): Error {
  const shaka = shakaLib();
  if (failure.kind === "status") {
    // Answered, but not 2xx; the status is the only detail worth carrying. A client error other than a timeout or a
    // rate limit (401, 403, 404, ...) will not change on a retry, so it is critical: Shaka's networking does not
    // retry it with the session again.
    return new shaka.util.Error(
      retriableStatus(failure.status)
        ? shaka.util.Error.Severity.RECOVERABLE
        : shaka.util.Error.Severity.CRITICAL,
      shaka.util.Error.Category.NETWORK,
      shaka.util.Error.Code.BAD_HTTP_STATUS,
      "",
      failure.status,
    ) as unknown as Error;
  }
  if (failure.kind === "network") {
    // No answer at all: no connection, a timeout, or a body that could not be read.
    return new shaka.util.Error(
      shaka.util.Error.Severity.RECOVERABLE,
      shaka.util.Error.Category.NETWORK,
      shaka.util.Error.Code.HTTP_ERROR,
      "",
    ) as unknown as Error;
  }
  if (failure.kind === "refused") {
    // Refused before sending: another origin, or not http(s). Another try cannot help.
    return new shaka.util.Error(
      shaka.util.Error.Severity.CRITICAL,
      shaka.util.Error.Category.NETWORK,
      shaka.util.Error.Code.REQUEST_FILTER_ERROR,
      "",
    ) as unknown as Error;
  }
  // "aborted": the app's own doing, and Shaka has a code for exactly that.
  return new shaka.util.Error(
    shaka.util.Error.Severity.CRITICAL,
    shaka.util.Error.Category.PLAYER,
    shaka.util.Error.Code.OPERATION_ABORTED,
  ) as unknown as Error;
}

/** Whether a status is worth Shaka's own retries: a server error, a timeout (408) or a rate limit (429). */
function retriableStatus(status: number): boolean {
  return status >= 500 || status === 408 || status === 429;
}

/** One numeric field of a thrown value, or null when it has none (the value may be anything at all). */
function readNumber(value: unknown, field: "code" | "category"): number | null {
  if (typeof value !== "object" || value === null) return null;
  try {
    const read = (value as Record<string, unknown>)[field];
    return typeof read === "number" ? read : null;
  } catch {
    // A throwing getter must not make the engine's error reduction throw: a failure without a code is still one.
    return null;
  }
}

/** Shaka's AbortableOperation, built here so that shakaFetch does not have to know about Shaka. */
function newOperation<T>(
  promise: Promise<T>,
  onAbort: () => Promise<void>,
): AbortableLike<T> {
  return new (shakaLib().util.AbortableOperation)(
    promise,
    onAbort,
  ) as unknown as AbortableLike<T>;
}

/**
 * Puts the app's Shaka globals, polyfills and caption-parser settings in place, once for the whole app run, and
 * makes `player` the media element Shaka sees. The element is set on every call, before anything Shaka does.
 */
function prepareShaka(player: object): void {
  if (prepared) {
    setShakaMediaElement(player);
    return;
  }
  // The platform's globals first: the bundle reads them as it loads. The first load installs them (`shakaLib`); a
  // setup after one that threw part way, with the bundle already loaded, installs them again here.
  if (loadedShaka !== null) installShakaGlobals();
  const shaka = shakaLib();
  // Before the polyfills, so their support probes see the real player and not a fresh, inert object.
  setShakaMediaElement(player);
  shaka.polyfill.installAll();
  // Amazon's integration turns off the JavaScript caption parsers: the platform's decoders do that work instead.
  shaka.media.ClosedCaptionParser.unregisterParser("video/mp4");
  shaka.media.ClosedCaptionParser.unregisterParser("video/mp2t");
  // Only once all of that is done: a throw above leaves the next tune to try again, not to run half set up.
  prepared = true;
}

/**
 * Shaka's scheme registry is one for the app, and at a cut two engines are up: the fetch plugin of each engine that is
 * not destroyed, by the folder of its playlist (`/Videos/{item}/`), oldest first. The last one is never taken out.
 */
const plugins: Array<{
  readonly folder: string;
  readonly plugin: ShakaSchemePlugin;
}> = [];

/**
 * A request goes to the engine whose folder it is under, else (and among equals) to the newest. Two blocks of one item
 * share a folder: the newest takes both, which is the same session's fetch to the same server, and each request is
 * still aborted by whichever engine made it (the operation is per request).
 */
const routeFetch: ShakaSchemePlugin = (uri, request, requestType) => {
  const own =
    [...plugins].reverse().find((entry) => uri.startsWith(entry.folder)) ??
    plugins[plugins.length - 1];
  return own.plugin(uri, request, requestType);
};

/** Points Shaka's fetches at the app's own fetcher, for the playlist's origin only. Returns what takes it out again. */
function registerFetchPlugin(source: EngineSource): () => void {
  const path = source.playlistUrl.split(/[?#]/, 1)[0];
  const entry = {
    folder: path.slice(0, path.lastIndexOf("/") + 1),
    plugin: makeShakaFetch({
      fetch: source.fetch,
      headers: source.headers,
      playlistUrl: source.playlistUrl,
      subtitleUrl: source.subtitle?.url,
      operation: newOperation,
      error: shakaErrorFor,
    }),
  };
  plugins.push(entry);
  for (const scheme of FETCH_SCHEMES) {
    const engine = networkingEngine();
    engine.registerScheme(
      scheme,
      routeFetch,
      engine.PluginPriority.APPLICATION,
      false,
    );
  }
  return () => {
    const at = plugins.indexOf(entry);
    if (at !== -1 && plugins.length > 1) plugins.splice(at, 1);
  };
}

/**
 * Adds `subtitle` to the loaded stream and shows it (#88), as Amazon's captions guide does for an out-of-band track:
 * after `load`, `addTextTrackAsync`, then select it and make text visible. The platform draws it in the captions view,
 * in the viewer's system caption style. A subtitle that fails is no tune failure: the picture plays on without it, and
 * only Shaka's numeric code is traced.
 */
async function showSubtitle(
  shakaPlayer: ShakaPlayerLike,
  subtitle: TextSubtitle,
): Promise<void> {
  // The media package would print every cue's text to the device log unless its logging is turned down; no subtitle
  // is shown unless the app's copy of its logger holds NONE (platformLogging.ts; whether it is the player's own copy is
  // an open device check, #164).
  if (!quietPlatformLogs()) {
    trace("play:subtitleskipped");
    return;
  }
  try {
    const track = await shakaPlayer.addTextTrackAsync(
      subtitle.url,
      subtitle.language ?? "und",
      "subtitles",
      SUBTITLE_MIME_TYPE,
    );
    shakaPlayer.selectTextTrack(track);
    await shakaPlayer.setTextTrackVisibility(true);
  } catch (e) {
    // Debug builds only: the subtitle did not load, by Shaka's code (never its message, which can hold the URL).
    trace("play:subtitlefailed", undefined, failureOf(e).code ?? undefined);
  }
}

/** Plays one tune with Shaka. See `StreamEngine` for what the player controller is promised. */
export function createShakaEngine(
  player: object,
  source: EngineSource,
  options: { readonly failFastSegments?: number } = {},
): StreamEngine {
  const failFastSegments = options.failFastSegments ?? FAIL_FAST_SEGMENTS;
  prepareShaka(player);
  // A first segment's failure is reported here at once (see `FAIL_FAST_SEGMENTS`); `failedEarly` then keeps every later
  // report of Shaka's for this engine from reaching the app, so the failure is said once.
  // The first segment URIs asked for, counted once each: Shaka's own retries of a request, which repeat its URI, do not use up the
  // window (audio, video and init requests made side by side are distinct URIs and each counts).
  const firstSegments = new Set<string>();
  // The window also closes when the picture plays (the player's `playing` event, listened to from `load` until `destroy`, and only
  // while the window is on): a segment that fails in the middle of a tune that is playing is Shaka's, however few were asked
  // before. A `playing` that arrives before this engine has had a segment answered is the previous stream's (the player may be
  // kept for the next, #321) and is ignored.
  let windowOpen = true;
  let segmentAnswered = false;
  const closeWindow = (): void => {
    if (segmentAnswered) windowOpen = false;
  };
  const media = player as ListeningElement;
  let listening = false;
  let failedEarly = false;
  let reportEarly: (failure: EngineFailure) => void = () => undefined;
  const fetch: StreamFetch = async (url, init) => {
    const segment = init.playlist !== true && init.subtitle !== true;
    const early =
      segment &&
      windowOpen &&
      (firstSegments.has(url) ||
        (firstSegments.size < failFastSegments && !!firstSegments.add(url)));
    const response = await source.fetch(url, init);
    if (segment) segmentAnswered = true;
    // Re-checked after the await: a request in flight when the picture played is Shaka's.
    if (
      early &&
      windowOpen &&
      !failedEarly &&
      !response.ok &&
      !LEFT_TO_SHAKA.has(response.status)
    ) {
      failedEarly = true;
      reportEarly({ kind: "stream", code: null, httpStatus: response.status });
    }
    return response;
  };
  const unregister = registerFetchPlugin({ ...source, fetch });

  let maybePlayer: ShakaPlayerLike | null = null;
  let creationFailure: unknown = null;
  try {
    maybePlayer = new (shakaLib().Player)() as unknown as ShakaPlayerLike;
  } catch (e) {
    // The platform refused to make a player: every load fails the same way, and there is nothing to destroy.
    creationFailure = e;
  }
  const shakaPlayer = maybePlayer;

  let destroyed = false;
  let started = false;
  const listeners: Array<(failure: EngineFailure) => void> = [];

  /** Hands one failure to every listener; a listener that throws is the listener's own problem. */
  const report = (failure: EngineFailure): void => {
    for (const listener of listeners) {
      try {
        listener(failure);
      } catch {
        // One listener must not stop the others from hearing about the failure.
      }
    }
  };

  // Set before the engine is returned, and no request is made before `load` (Shaka fetches nothing until then), which the controller
  // calls after `onError` (playerController.ts: `engine.onError(...)` then `engine.load(...)`): an early report is never lost.
  reportEarly = (failure) => {
    if (!destroyed) report(failure);
  };

  // Added once, right after Shaka made the player: from here on, a failure Shaka reports itself reaches the app.
  shakaPlayer?.addEventListener("error", (event) => {
    if (destroyed || failedEarly) return;
    // Every error event is the tune's failure, RECOVERABLE ones included: Shaka retries a request itself before it
    // raises one, and after an error on an on-demand stream (all this app plays) it does not retry streaming; the
    // picture stops. Requests that cannot succeed (a 401, a 403) are critical and not retried (shakaErrorFor).
    report(failureOf(event.detail));
  });

  const load = async (startSeconds: number): Promise<EngineFailure | null> => {
    if (destroyed || started) return { kind: "player", code: null };
    started = true;
    if (shakaPlayer === null) return failureOf(creationFailure);
    // Only for an engine that is attached to the player and only with the window on (0 leaves the shared element alone); a
    // platform that throws is not the load's failure.
    if (failFastSegments > 0) {
      try {
        media.addEventListener?.("playing", closeWindow);
        listening = media.addEventListener !== undefined;
      } catch {
        // The window then stays open until a segment is answered: it is only an early report, never a failure.
      }
    }
    try {
      await shakaPlayer.attach(player);
      // A false result means Shaka did not recognise a configuration key, so the tune would not play as meant to.
      if (!shakaPlayer.configure(SHAKA_CONFIG))
        return { kind: "player", code: null };
      const began = Date.now();
      await shakaPlayer.load(
        source.playlistUrl,
        startSeconds,
        PLAYLIST_MIME_TYPE,
      );
      // Debug builds only (#485): with `play:prescan`, tells the app's playlist check from Shaka's own parse.
      if (__DEV__) trace("play:shakaload", undefined, Date.now() - began);
      // Not awaited: the picture never waits on the subtitle (#88). It is added only to an engine still in use.
      const subtitle = source.subtitle;
      if (subtitle !== undefined && !destroyed) {
        void showSubtitle(shakaPlayer, subtitle);
      }
      return null;
    } catch (e) {
      return failureOf(e);
    }
  };

  const onError = (listener: (failure: EngineFailure) => void): void => {
    listeners.push(listener);
  };

  // One teardown, however many callers: each gets the same promise, so whoever awaits a later `destroy` (the
  // controller's release, after an early interrupt) waits for Shaka to finish with the player before it is
  // deinitialised.
  let destroying: Promise<void> | null = null;
  const destroy = (): Promise<void> => {
    if (destroying !== null) return destroying;
    destroyed = true;
    listeners.length = 0;
    // The player may be kept for the next stream (#321): nothing of this engine stays on it.
    if (listening) {
      listening = false;
      try {
        media.removeEventListener?.("playing", closeWindow);
      } catch {
        // The platform's message is not kept.
      }
    }
    destroying = (async () => {
      if (shakaPlayer !== null) {
        try {
          await shakaPlayer.destroy();
        } catch {
          // Shaka's teardown failure is not worth reporting: nothing is playing any more and nothing to retry.
        }
      }
      releaseShakaMediaElement(player);
      unregister();
    })();
    return destroying;
  };

  return { load, onError, destroy };
}
