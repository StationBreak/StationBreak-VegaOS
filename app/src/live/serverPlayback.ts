import {
  itemId,
  LanguageCodes,
  Codecs,
  flagsOf,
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
import { HlsUrls, TOO_LARGE_CAUSE } from "@stationbreak/jellyfin";
import {
  MAX_PLAYLIST_BYTES,
  MAX_SUBTITLE_BYTES,
  type StreamFetch,
  type StreamResponse,
} from "./streamFetch";
import type {
  ChooseResult,
  PlaybackSource,
  PlaybackTarget,
} from "./playbackSource";
import type { TextSubtitle } from "./player/streamEngine";
import { FALLBACK_CAPABILITIES } from "./capabilityProbe";
import { trace } from "../debugTrace";

// The server re-encodes the video rather than copying it into fragmented MP4. On a Fire TV stick (Vega OS 2.0) a copied
// stream decoded garbled and failed with MEDIA_ERR_DECODE (code 3) half a second after the first segment; fragmented MP4
// was only ever measured with a forced transcode (docs in packages/jellyfin/src/hlsUrls.ts). That failure was seen before
// the manifest declared the audio services (#96), so it may have been the missing audio sink; whether a copied stream now
// plays is a device check in the playback matrix (#99). Until then the forced transcode is the configuration that plays.
const FORCE_TRANSCODE = true;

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
  authorizedBytes(
    session: Session,
    url: string,
    options: { readonly item: ItemId; readonly maxBytes?: number },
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

const NOT_OK_STATUS: ReadonlyMap<MediaServerError["kind"], number> = new Map([
  ["NotFound", 404],
  ["SessionExpired", 401],
  ["HttpForbidden", 403],
  ["HttpUnauthorized", 401],
]);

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

export class ServerPlaybackSource implements PlaybackSource {
  private lastEncoding: {
    readonly session: Session;
    readonly playSession: PlaySessionId;
  } | null = null;

  // Counts describes and releases, however a describe ends. A describe that finds the count moved on was overtaken (by a
  // newer describe or a release): its transcode is stopped there and then, as the one slot above holds only the last (#168).
  private epoch = 0;

  private expiredSignalled = false;

  // What plays now, for the pickers (#88): set when a describe completes, none while one is in flight or after a release.
  private programme: {
    readonly item: ItemId;
    readonly session: Session;
    readonly sources: readonly MediaSource[];
    readonly source: MediaSource;
    readonly audioIndex: number | null;
    readonly subtitle: SubtitleCarry;
  } | null = null;

  // What the viewer chose for the programme on air (#88): the exact version, audio track and subtitle, for the next describe
  // of this item. It belongs to one session, one item and one version, and ends with any of them: the next programme gets
  // the carried language, not the track. A release does not end it (the programme is still on: the app came back from the
  // background, a stream failed and is tried again); a describe of another item or session does.
  private chosen: {
    readonly item: ItemId;
    readonly session: Session;
    readonly sourceId: MediaSourceId;
    readonly audioIndex?: number;
    readonly subtitle?: SubtitleCarry;
  } | null = null;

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
    // Every describe overtakes the one before it, whatever it ends with: the last stream's transcode is stopped now.
    this.stopPrevious();
    const mine = ++this.epoch;
    this.programme = null;
    const session = this.currentSession();
    if (session === null) return { kind: "none", reason: "noSession" };
    let item: ItemId;
    try {
      item = itemId(id);
    } catch {
      return { kind: "none", reason: "noStream" };
    }
    // A choice ends with its item (the next programme gets the language) and with its session.
    if (
      this.chosen !== null &&
      (this.chosen.session !== session || this.chosen.item.value !== item.value)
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
    const info = await this.media.playbackInfo(
      session,
      item,
      playbackRequest(capabilities, 0n, null, null, FORCE_TRANSCODE),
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
    // Overtaken while the server answered: the transcode it just started is stopped now, as nothing will play it.
    if (this.epoch !== mine) {
      if (playSessionId !== null) this.stop(session, playSessionId);
      return { kind: "none", reason: "noStream" };
    }
    // The remembered version, while the item still offers it (silently the server's default otherwise).
    // The version the viewer chose for this programme comes first, then the remembered one.
    const choice = this.chosen;
    const remembered = TrackCarry.version(choices.version, sources);
    const source =
      sources.find(
        (s) => choice !== null && s.id.value === choice.sourceId.value,
      ) ??
      sources.find(
        (s) => remembered !== null && s.id.value === remembered.value,
      ) ??
      sources.find((s) => s.supportsTranscoding) ??
      sources[0];
    if (source === undefined) return { kind: "none", reason: "noStream" };
    const carried = withChoice(
      TrackCarry.tracksFor(choices.preferences, source),
      choice !== null && choice.sourceId.value === source.id.value
        ? choice
        : null,
      source,
    );
    if (playSessionId !== null) {
      this.lastEncoding = { session, playSession: playSessionId };
    }
    const urls = new HlsUrls(session.address, info.value.itemId, playSessionId);
    const shown = subtitleFor(
      urls,
      source,
      carried.tracks.subtitles,
      carried.subtitleChosen,
    );
    const playlistUrl = urls.hls(
      source,
      carried.tracks.audioIndex,
      shown.burnIn ?? null,
      capabilities,
      FORCE_TRANSCODE,
      {
        // Fragmented MP4 is the container measured to play through the media source (see hlsUrls.ts); the server serves it
        // (measured, Jellyfin 12.4).
        fragmentedMp4: true,
      },
    );
    this.programme = {
      item,
      session,
      sources,
      source,
      audioIndex: carried.tracks.audioIndex,
      subtitle: carried.tracks.subtitles,
    };
    return {
      kind: "hlsMse",
      playlistUrl,
      headers: {},
      fetch: this.fetchFor(session, info.value.itemId),
      startOffsetMs: Math.max(0, offsetMs),
      ...(shown.subtitle === undefined ? {} : { subtitle: shown.subtitle }),
      // Forced transcode: the server always transcodes this stream (FORCE_TRANSCODE).
      report: {
        sourceId: source.id,
        playSessionId,
        playMethod: "Transcode",
        runtime: source.runtime === null ? null : Number(source.runtime),
      },
    };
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

  playing(): PlayingTracks | null {
    const now = this.programme;
    if (now === null || this.currentSession() !== now.session) return null;
    return {
      sources: now.sources,
      sourceId: now.source.id,
      audioIndex: now.audioIndex,
      subtitle: now.subtitle,
      // Forced transcode: the server always transcodes this stream (FORCE_TRANSCODE).
      transcoding: FORCE_TRANSCODE,
    };
  }

  async choose(choice: TrackPickerChoice): Promise<ChooseResult> {
    const now = this.programme;
    if (now === null || this.currentSession() !== now.session) return "stale";
    // Judged against what the programme is turning into: an earlier choice not yet played counts, so a revert is not lost.
    const own =
      this.chosen !== null &&
      this.chosen.session === now.session &&
      this.chosen.item.value === now.item.value
        ? this.chosen
        : null;
    const effective = effectiveOf(now, own);
    const verdict = judge(choice, effective);
    if (verdict !== "go") return verdict;
    // What is kept is what the stream is, never what the caller says it is.
    const exact = exactChoice(choice, effective.source);
    // From here on the next describe of this item plays it, whatever the device manages to keep.
    const base =
      own !== null && own.sourceId.value === effective.source.id.value
        ? own
        : {
            item: now.item,
            session: now.session,
            sourceId: effective.source.id,
          };
    this.chosen = choiceOf(exact, base);
    const kept = await this.keep(exact, now.session, now.item);
    return kept ? "applied" : "appliedUnsaved";
  }

  /** Keeps what the choice carries to the next programme on the device; true when it did (or there was nothing to keep). */
  private async keep(
    choice: TrackPickerChoice,
    session: Session,
    item: ItemId,
  ): Promise<boolean> {
    const store = this.options.tracks;
    if (store === undefined) return true;
    const account = libraryAccount(session.server.id, session.userId);
    let write: Promise<boolean> | null = null;
    try {
      if (choice.kind === "audio") {
        // A track with no language leaves nothing to carry: the one the viewer has kept stays.
        if (choice.language !== null) {
          write = store.saveAudioLanguage(account, choice.language);
        }
      } else if (choice.kind === "subtitle") {
        // Only a track with a language that is text carries: a picture track is burned in, which turns nothing it needs.
        if (choice.text && choice.language !== null) {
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

  release(): void {
    this.programme = null;
    // A describe still in flight is overtaken by this: it stops its own transcode when it lands.
    this.epoch++;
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

  private fetchFor(bound: Session, item: ItemId): StreamFetch {
    return async (url, init): Promise<StreamResponse> => {
      // Only the session this stream was described for: not a later one, and none after a sign-out.
      if (this.currentSession() !== bound) throw new NoAnswer();
      // The player says which requests are playlists (by Shaka's request type, not the URL), so they get the small cap.
      const playlist = init.playlist === true;
      const subtitle = !playlist && init.subtitle === true;
      let answer: ServerResult<Uint8Array>;
      try {
        answer = await this.media.authorizedBytes(bound, url, {
          item,
          maxBytes: playlist
            ? MAX_PLAYLIST_BYTES
            : subtitle
              ? MAX_SUBTITLE_BYTES
              : undefined,
        });
      } catch (e) {
        trace(
          "feed:threw",
          e instanceof Error ? e.name.toLowerCase() : typeof e,
        );
        throw new NoAnswer();
      }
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
        if (answer.error.kind === "SessionExpired") this.expired();
        const status = NOT_OK_STATUS.get(answer.error.kind);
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

/** What the carried tracks become once a choice for this programme is laid over them. */
interface ChosenTracks {
  readonly tracks: ReturnType<typeof TrackCarry.tracksFor>;
  /** True when the subtitle is the viewer's choice for this programme, not the carried one. */
  readonly subtitleChosen: boolean;
}

/**
 * `carried` with the viewer's choice for this programme laid over it (`chosen` is one that belongs to `source`): the
 * exact audio track and subtitle, where the version has them. A choice naming a stream the version lacks is ignored.
 */
function withChoice(
  carried: ReturnType<typeof TrackCarry.tracksFor>,
  chosen: {
    readonly audioIndex?: number;
    readonly subtitle?: SubtitleCarry;
  } | null,
  source: MediaSource,
): ChosenTracks {
  const has = (kind: "AUDIO" | "SUBTITLE", index: number): boolean =>
    source.streams.some((s) => s.kind === kind && s.index === index);
  const audioIndex =
    chosen?.audioIndex !== undefined && has("AUDIO", chosen.audioIndex)
      ? chosen.audioIndex
      : carried.audioIndex;
  const wanted = chosen?.subtitle;
  const usable =
    wanted !== undefined &&
    (wanted.kind !== "track" || has("SUBTITLE", wanted.index));
  return {
    tracks: { audioIndex, subtitles: usable ? wanted : carried.subtitles },
    subtitleChosen: usable,
  };
}

/** The subtitle stream index that shows under `carried` in `source`, or null for none. */
function shownIndex(
  carried: SubtitleCarry,
  source: MediaSource,
): number | null {
  const wanted =
    carried.kind === "track"
      ? carried.index
      : carried.kind === "serverDefault"
        ? source.defaultSubtitleIndex
        : null;
  return source.streams.some((s) => s.kind === "SUBTITLE" && s.index === wanted)
    ? wanted
    : null;
}

/**
 * Whether a choice from the pickers is for what plays now: `stale` when it names another version, a stream this version
 * does not have or of another kind, or a version the item did not offer; `unchanged` when it is what already plays;
 * `go` otherwise.
 */
function judge(
  choice: TrackPickerChoice,
  now: Effective,
): "go" | "stale" | "unchanged" {
  const here = now.source;
  const has = (kind: "AUDIO" | "SUBTITLE", index: number): boolean =>
    here.streams.some((s) => s.kind === kind && s.index === index);
  // After a version choice the tracks are not known until it plays (they come from what is carried): nothing is
  // "unchanged" then.
  const same = (unchanged: boolean): "go" | "unchanged" =>
    unchanged && !now.uncertain ? "unchanged" : "go";
  switch (choice.kind) {
    case "audio":
      if (choice.sourceId.value !== here.id.value) return "stale";
      if (!has("AUDIO", choice.index)) return "stale";
      return same(choice.index === (now.audioIndex ?? here.defaultAudioIndex));
    case "subtitle":
      if (choice.sourceId.value !== here.id.value) return "stale";
      if (!has("SUBTITLE", choice.index)) return "stale";
      return same(choice.index === shownIndex(now.subtitle, here));
    case "subtitleOff":
      return same(
        shownIndex(now.subtitle, here) === null &&
          now.subtitle.kind !== "serverDefault",
      );
    case "subtitleServerDefault":
      return same(now.subtitle.kind === "serverDefault");
    case "version":
      if (!now.sources.some((s) => s.id.value === choice.sourceId.value)) {
        return "stale";
      }
      return choice.sourceId.value === here.id.value ? "unchanged" : "go";
  }
}

/** What the programme on air is, with the viewer's earlier choice not yet played laid over it. */
interface Effective {
  readonly sources: readonly MediaSource[];
  readonly source: MediaSource;
  readonly audioIndex: number | null;
  readonly subtitle: SubtitleCarry;
  /** True when a version choice is pending: its tracks come from what is carried, so they are not known here. */
  readonly uncertain: boolean;
}

function effectiveOf(
  now: {
    readonly sources: readonly MediaSource[];
    readonly source: MediaSource;
    readonly audioIndex: number | null;
    readonly subtitle: SubtitleCarry;
  },
  own: {
    readonly sourceId: MediaSourceId;
    readonly audioIndex?: number;
    readonly subtitle?: SubtitleCarry;
  } | null,
): Effective {
  if (own === null) return { ...now, uncertain: false };
  const source =
    now.sources.find((s) => s.id.value === own.sourceId.value) ?? now.source;
  if (source.id.value !== now.source.id.value) {
    return {
      sources: now.sources,
      source,
      audioIndex: own.audioIndex ?? null,
      subtitle: own.subtitle ?? { kind: "serverDefault" },
      uncertain: true,
    };
  }
  return {
    sources: now.sources,
    source,
    audioIndex: own.audioIndex ?? now.audioIndex,
    subtitle: own.subtitle ?? now.subtitle,
    // A choice with no track in it is a version choice (perhaps back to the version that played): the tracks come from what
    // is carried when it plays, so they are not known here.
    uncertain: own.audioIndex === undefined && own.subtitle === undefined,
  };
}

/**
 * `choice` with the facts a keep depends on read from the stream it names in `source`: its language, whether it is text and
 * whether it is for the hard of hearing. The caller's values for those are not trusted. (`judge` has already found the
 * stream.)
 */
function exactChoice(
  choice: TrackPickerChoice,
  source: MediaSource,
): TrackPickerChoice {
  if (choice.kind !== "audio" && choice.kind !== "subtitle") return choice;
  const stream = source.streams.find((s) => s.index === choice.index);
  if (stream === undefined) return choice;
  const language = LanguageCodes.canonical(stream.language);
  if (choice.kind === "audio") return { ...choice, language };
  return {
    ...choice,
    language,
    hearingImpaired: flagsOf(stream).sdh,
    text: Codecs.isTextSubtitle(stream.codec),
  };
}

/** The programme's choice with `choice` added: a version choice names no track, so it drops the track ones. */
function choiceOf(
  choice: TrackPickerChoice,
  base: {
    readonly item: ItemId;
    readonly session: Session;
    readonly sourceId: MediaSourceId;
    readonly audioIndex?: number;
    readonly subtitle?: SubtitleCarry;
  },
): {
  readonly item: ItemId;
  readonly session: Session;
  readonly sourceId: MediaSourceId;
  readonly audioIndex?: number;
  readonly subtitle?: SubtitleCarry;
} {
  switch (choice.kind) {
    case "audio":
      return { ...base, audioIndex: choice.index };
    case "subtitle":
      return { ...base, subtitle: { kind: "track", index: choice.index } };
    case "subtitleOff":
      return { ...base, subtitle: { kind: "off" } };
    case "subtitleServerDefault":
      return { ...base, subtitle: { kind: "serverDefault" } };
    case "version":
      return {
        item: base.item,
        session: base.session,
        sourceId: choice.sourceId,
      };
  }
}
