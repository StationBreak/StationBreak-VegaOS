// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type {
  CleartextAcknowledgement,
  ServerAddress,
} from "../model/serverAddress";
import type { SpkiPin } from "../model/certificates";
import type {
  CollectionMemberPage,
  CollectionPage,
  ItemIdPage,
  ItemPage,
  Library,
  LibraryItemsPage,
  SeriesInfo,
  SeriesPage,
} from "../model/types";
import type { ItemId, PlaySessionId } from "../model/ids";
import type {
  PlaybackInfo,
  PlaybackReport,
  PlaybackRequest,
  UserItemState,
} from "../model/playback";
import type { ServerInfo } from "../model/serverInfo";
import type { Session, SignInRequest, StoredSession } from "../model/session";

import type { QuickConnectState } from "./quickConnectState";
import type { ServerResult } from "./serverResult";

/** Milliseconds since 1970-01-01T00:00:00Z, the TypeScript stand-in for `kotlin.time.Instant`. */
export type Instant = bigint;

/**
 * The overview, year, genres and runtime of an item for its detail screen. This is the port-local shape of the Kotlin
 * `ItemDetails` model: the adapter strips markup, control and direction characters and caps lengths before the value
 * crosses the port.
 */
export interface ItemDetails {
  readonly overview: string | null;
  readonly productionYear: number | null;
  readonly genres: readonly string[];
  readonly runtime: bigint | null;
  /** The parental rating as the server words it ("PG-13", "TV-MA"), cleaned and at most 12 characters; null when it has none. */
  readonly officialRating: string | null;
  /** The critics' score, whole, 0 to 100; null when the server has none or one outside that range. */
  readonly criticRating: number | null;
  /** The audience's score, 0 to 10; null when the server has none or one outside that range. */
  readonly communityRating: number | null;
  /** The first media source in short, for the panel's tags; null when the server sent no tracks. */
  readonly media: MediaSummary | null;
  /** The item's own logo image, else its nearest parent's (an episode has its series'); null when it has none or a tag that is not safe. */
  readonly logo: ItemLogo | null;
}

/**
 * Which logo image to ask for (Fire `ItemLogo`): the item that holds it and its image tag. The tag travels as a query value, so it is only a
 * short run of the characters a Jellyfin tag is made of (`[A-Za-z0-9_-]{1,64}`); anything else is no logo.
 */
export interface ItemLogo {
  readonly owner: ItemId;
  readonly tag: string;
}

/** The most bytes of one logo image the adapter answers (Fire `MAX_LOGO_BYTES`, 1 MiB). */
export const MAX_LOGO_BYTES = 1 << 20;

/**
 * What the first media source of an item is, for the details panel's tags (Fire `MediaSummary`): the picture's size in pixels, the channel
 * count of the audio the player would pick by default, and whether any subtitle track exists. Each size or count is null when the server did
 * not say.
 */
export interface MediaSummary {
  readonly videoWidth: number | null;
  readonly videoHeight: number | null;
  readonly audioChannels: number | null;
  readonly hasSubtitles: boolean;
}

/**
 * A server found at `address`, and what it said about itself. `resolvedByFallback` is true when the address was chosen
 * by falling back from `https` to `http` rather than typed that way, so the UI can show it differently. It is the
 * address's own flag, so it travels with the address wherever that is stored.
 */
export interface ResolvedServer {
  readonly address: ServerAddress;
  readonly server: ServerInfo;
  readonly resolvedByFallback: boolean;
}

/** A [ResolvedServer] from a server and the address it was found at. */
export function resolvedServer(
  address: ServerAddress,
  server: ServerInfo,
): ResolvedServer {
  return {
    address,
    server,
    resolvedByFallback: address.viaFallback,
  };
}

/** The most items one `items` call may ask for, so an answer stays well inside the adapter's size limit. */
export const MAX_PAGE_SIZE = 200;

/**
 * The port to a media server (ADR-0005). Only domain types cross it: no SDK or HTTP type, no `Error` and no URL in an
 * error. Methods return a [ServerResult] and don't throw for server problems; cancellation is the one exception and
 * propagates as usual, except that a caller's own `AbortSignal` (the report calls below) ends as a `Timeout` result.
 *
 * The abort contract of the five report calls (`reportStart`, `reportProgress`, `reportStopped`, `userData`,
 * `markPlayed`): each takes an optional trailing `signal`, the caller's way to give up on a call that takes too long. A
 * call whose signal is already aborted sends nothing; one aborted while it runs is cut. Either way it ends as a
 * `Timeout` result and does not throw, and a POST that was cut may or may not have run on the server (its outcome is
 * unknown, as with a timeout). Only the fact that the signal aborted is used, never its `reason`. Cutting a running
 * request is best effort (it depends on the platform's `fetch`); not starting one after the caller has given up is
 * not. A call whose signal is already aborted ends as `Timeout` only after the transport-safety check, which still
 * wins: on a transport that is not safe it ends as `TransportUnsafe`.
 *
 * `AbortSignal` is the one DOM-lib type in core: `tsconfig.base.json` sets no `lib`, so TypeScript's default for the ES2022
 * target supplies it on every target, and declaring a second copy would only risk drifting from it. The server-binding
 * probe takes no signal, so an abort that lands during it never turns the probe's result into anything: the probe finishes,
 * and the call then ends as `Timeout` with nothing sent.
 *
 * Constraint for requests that are not API calls (images, streams; who supplies their `Authorization` is open until
 * F0.5/F1.x): the header goes on the shared client, never into a URL or query string, because URLs leak through proxy
 * logs, history and diagnostics.
 */
export interface MediaServer {
  /**
   * Turns whatever the user typed into a verified Jellyfin 12 server, or says why not. With no scheme in `input` it
   * tries `https` first and falls back to `http` only when the server refused, was unreachable, or answered a TLS hello
   * in plain text; an explicit scheme is honoured exactly. Setup only: afterwards use `connect`. The probe carries no
   * credentials of any kind.
   */
  discover(input: string): Promise<ServerResult<ResolvedServer>>;

  /**
   * Probes `address` on its own scheme and never downgrades it. The result's address differs from `address` only when
   * the server redirected `http` to `https` on the same host, port and subpath. Cleartext to an address that needs
   * confirmation needs `acknowledgement` built from exactly that address, otherwise this returns
   * `CleartextNotConfirmed` without sending anything.
   */
  connect(
    address: ServerAddress,
    acknowledgement?: CleartextAcknowledgement | null,
  ): Promise<ServerResult<ResolvedServer>>;

  /**
   * Trusts exactly `pin` for the `https` address `input` names (`https` unless the input says otherwise, and the typed
   * or default port), then probes that address afresh, credential-free, on the client that now trusts it. `pin` is the
   * SPKI a failed handshake carried (`CertificateEvidence.spki`), never one fetched again. On success the pin stays in
   * force for every later request to that exact scheme, host and port, and the result's address is the one to store
   * with it. On any failure, including a different certificate than `pin` (`TlsCertificateChanged`), or when the caller
   * is cancelled, the pin is removed again. An `http` `input` or one that isn't an address is `InvalidAddress`: a pin is
   * never made over cleartext.
   */
  trust(input: string, pin: SpkiPin): Promise<ServerResult<ResolvedServer>>;

  /**
   * Signs in with a password (R19, R20). The server is probed first (credential-free), and the credentials go only to
   * the address that probe ended at, so a session's address may differ from the request's by an adopted `http` to
   * `https` redirect. Cleartext that needs confirmation and has none returns `CleartextNotConfirmed` with nothing sent.
   * A bad password is `HttpUnauthorized`, a locked user `HttpForbidden`, a redirect on the credentialed call
   * `Redirected`. The password is zero-filled when the call ends, whatever the outcome.
   */
  signIn(request: SignInRequest): Promise<ServerResult<Session>>;

  /**
   * Turns a `stored` session back into a [Session] if the server it came from still accepts it: probes the stored
   * address first, and a different server ID returns `ServerMismatch` before the token is sent anywhere (R1). A revoked
   * token is `SessionExpired`. This is the only way to use a token the adapter didn't issue in this run.
   */
  resume(stored: StoredSession): Promise<ServerResult<Session>>;

  /**
   * A Quick Connect sign-in as a flow of [QuickConnectState]. Collecting starts it; cancelling the collector stops it
   * and sends nothing more. Ends in `SignedIn`, `Expired`, `Denied` or `Failed` (`QuickConnectDisabled` means offer a
   * password instead).
   */
  quickConnect(
    address: ServerAddress,
    acknowledgement?: CleartextAcknowledgement | null,
  ): AsyncIterable<QuickConnectState>;

  /**
   * Asks the server to forget `session`'s token (`POST /Sessions/Logout`) with a short timeout. A failure here means the
   * token is orphaned on the server until this device signs in again; it never means the TV still holds it. Callers
   * clear the stored session (`SessionRepository.clear`, called by the app's `SessionService.signOut`).
   */
  revoke(session: Session): Promise<ServerResult<void>>;

  /**
   * The video-capable libraries the user can see (`GET /UserViews`): movies, TV shows, mixed content, home videos and
   * music videos. Playlists, collections, music and anything else are left out. A library the user hid from the
   * server's home screen is listed too (`includeHidden`, spec 26): hiding it there is a display setting, not a reason to
   * drop it from the channels, and a listing that left it out would read as the library going missing.
   */
  libraries(session: Session): Promise<ServerResult<readonly Library[]>>;

  /**
   * Which of the library IDs in `candidates` still exist and are reachable for the signed-in user, whatever their kind
   * or the user's display settings (hidden or grouped views). It asks about the IDs themselves, not the user's list of
   * views, so it answers one question only: whether a chosen library is gone. It is not a list to pick libraries from.
   * Jellyfin still answers for a library folder the user has lost access to, so that case reads as existing.
   */
  existingLibraryIds(
    session: Session,
    candidates: ReadonlySet<ItemId>,
  ): Promise<ServerResult<ReadonlySet<ItemId>>>;

  /**
   * One page of `library`'s direct children, from `startIndex` (at least 0) with at most `limit` items (1 to
   * [MAX_PAGE_SIZE]). The total count is the whole library's, so a caller can page. A bad `startIndex` or `limit` is a
   * caller bug and is rejected before any request.
   */
  items(
    session: Session,
    library: Library,
    startIndex: number,
    limit: number,
  ): Promise<ServerResult<ItemPage>>;

  /**
   * One page of every video item under `library`, at any depth (movies, episodes, videos and music videos; not series,
   * seasons or folders), for the library cache. The items carry the fields the cache needs and come in a stable, total
   * order. For a library that doesn't change, paging by `startIndex` therefore neither skips nor repeats an item. A
   * library that changes mid-walk can shift offsets: that is the sync's job, not this call's. `limit` is 1 to
   * [MAX_PAGE_SIZE]. The total count is asked for, and returned, on the first page (`startIndex` 0) only.
   *
   * With `changedSince` the call returns only items the server saved at or after that UTC moment (`MinDateLastSaved`).
   */
  libraryItems(
    session: Session,
    library: Library,
    startIndex: number,
    limit: number,
    changedSince?: Instant | null,
  ): Promise<ServerResult<LibraryItemsPage>>;

  /**
   * One page of the IDs of the same items `libraryItems` returns, with nothing else, for finding what the server no
   * longer has. Paging and the total count work as for `libraryItems`, and the argument rules are the same.
   */
  libraryItemIds(
    session: Session,
    library: Library,
    startIndex: number,
    limit: number,
  ): Promise<ServerResult<ItemIdPage>>;

  /**
   * One page of the series under `library`, at any depth, for the library cache (spec 10): each with its name, its
   * official rating (exactly as the server sends it, or null), and its genres and tags. Paging, the stable order, the
   * total count on the first page only, `changedSince` (`MinDateLastSaved`) and the argument rules are those of
   * `libraryItems`, which still leaves series out.
   */
  librarySeries(
    session: Session,
    library: Library,
    startIndex: number,
    limit: number,
    changedSince?: Instant | null,
  ): Promise<ServerResult<SeriesPage>>;

  /**
   * One page of the IDs of the series `librarySeries` returns, with nothing else, for finding the series the server no
   * longer has. Paging and the total count work as for `libraryItemIds`, and the argument rules are the same.
   */
  librarySeriesIds(
    session: Session,
    library: Library,
    startIndex: number,
    limit: number,
  ): Promise<ServerResult<ItemIdPage>>;

  /**
   * One series read directly by its `id`, or null when the server has no such series (a missing item, or one that is
   * not a series). The server's series lists can leave a series out when it holds the same show twice (two series items
   * with one provider id), yet still answers for it by id, so this finds a series that episodes reference and
   * `librarySeries` never returns. Only a failure to ask or to read the answer is an error.
   */
  seriesById(
    session: Session,
    id: ItemId,
  ): Promise<ServerResult<SeriesInfo | null>>;

  /**
   * One page of the collections (BoxSets) the signed-in account can see, with no library (`Recursive=true` and
   * `IncludeItemTypes=BoxSet`), for the library cache (spec 10). Paging, the stable order, the total count on the first
   * page only, `changedSince` (`MinDateLastSaved`: a BoxSet whose members changed is returned, because that bumps the
   * BoxSet) and the argument rules are those of `libraryItems`.
   */
  collections(
    session: Session,
    startIndex: number,
    limit: number,
    changedSince?: Instant | null,
  ): Promise<ServerResult<CollectionPage>>;

  /**
   * One page of the IDs of the collections `collections` returns, with nothing else, for finding the collections the
   * server no longer has. Paging and the total count work as for `libraryItemIds`, and the argument rules are the same.
   */
  collectionIds(
    session: Session,
    startIndex: number,
    limit: number,
  ): Promise<ServerResult<ItemIdPage>>;

  /**
   * One page of the direct members of `collection` (`ParentId`, never recursive: a recursive call would flatten nested
   * collections), each as its ID and kind. Images and user data are not asked for. Paging, the stable order, the total
   * count on the first page only and the argument rules are those of `libraryItems`.
   */
  collectionMembers(
    session: Session,
    collection: ItemId,
    startIndex: number,
    limit: number,
  ): Promise<ServerResult<CollectionMemberPage>>;

  /**
   * Asks how `item` can be played on a device with `request`'s capabilities, starting at `request.start`. A null
   * `audioIndex` or `subtitleIndex` means the server applies the user's preferences. The result has the media sources
   * with their streams, the play session to report under, and a URL builder. No URL, path or key the server supplied is
   * passed on (R2).
   */
  playbackInfo(
    session: Session,
    item: ItemId,
    request: PlaybackRequest,
  ): Promise<ServerResult<PlaybackInfo>>;

  /** Tells the server to stop the transcode it runs for `playSession` and free its files. */
  stopEncoding(
    session: Session,
    playSession: PlaySessionId,
  ): Promise<ServerResult<void>>;

  /** Tells the server playback of `report`'s item began (`POST /Sessions/Playing`). `signal`: see the abort contract above. */
  reportStart(
    session: Session,
    report: PlaybackReport,
    signal?: AbortSignal,
  ): Promise<ServerResult<void>>;

  /** Tells the server how far playback has got (`POST /Sessions/Playing/Progress`). `signal`: see the abort contract above. */
  reportProgress(
    session: Session,
    report: PlaybackReport,
    signal?: AbortSignal,
  ): Promise<ServerResult<void>>;

  /**
   * Tells the server playback ended at `report`'s position (`POST /Sessions/Playing/Stopped`). Left alone, the server
   * stores that position as the resume point (or marks the item played). `failed` sends `Failed=true`, which the server
   * answers by leaving the user data alone; it is for an end caused by an error, and the live reporter also sends it on a
   * normal leave on purpose, since it reports a safe position and marks played itself (#192, ADR-0018 of the reference
   * app). It is sent on this call only. `signal`: see the abort contract above.
   */
  reportStopped(
    session: Session,
    report: PlaybackReport,
    failed?: boolean,
    signal?: AbortSignal,
  ): Promise<ServerResult<void>>;

  /** The signed-in user's resume position and played flag for `itemId` (`GET /UserItems/{itemId}/UserData`). `signal`: see the abort contract above. */
  userData(
    session: Session,
    itemId: ItemId,
    signal?: AbortSignal,
  ): Promise<ServerResult<UserItemState>>;

  /**
   * The overview, year, genres and runtime of `itemId` for the signed-in user (`GET /Items/{itemId}`), fetched when a
   * screen asks. The text is untrusted server input: the adapter strips markup, control and direction characters and
   * caps the lengths before it crosses the port.
   */
  itemDetails(
    session: Session,
    itemId: ItemId,
  ): Promise<ServerResult<ItemDetails>>;

  /**
   * The image of `logo` as the signed-in user, scaled by the server to at most `maxHeight` pixels tall
   * (`GET Items/{owner}/Images/Logo?tag=&maxHeight=`). The bytes are untrusted: the adapter answers at most `MAX_LOGO_BYTES` of them and never
   * an answer that is not a PNG, JPEG, WebP or GIF; the caller decodes them with bounds of its own. The token travels in the header as on every
   * other call; the bytes, the URL and the tag are never logged.
   */
  logo(
    session: Session,
    logo: ItemLogo,
    maxHeight: number,
  ): Promise<ServerResult<Uint8Array>>;

  /** Marks `itemId` played for the signed-in user (`POST /UserPlayedItems/{itemId}`). `signal`: see the abort contract above. */
  markPlayed(
    session: Session,
    itemId: ItemId,
    signal?: AbortSignal,
  ): Promise<ServerResult<void>>;
}
