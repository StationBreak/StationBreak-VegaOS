// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  failure,
  type ClientIdentity,
  type CleartextAcknowledgement,
  type CollectionMemberPage,
  type CollectionPage,
  type DeviceIdProvider,
  type Instant,
  type ItemDetails,
  type ItemId,
  type ItemIdPage,
  type ItemPage,
  type Library,
  type LibraryItemsPage,
  type MediaServer,
  type PlaybackInfo,
  type PlaybackReport,
  type PlaybackRequest,
  type PlaySessionId,
  type QuickConnectState,
  type ResolvedServer,
  type SeriesInfo,
  type SeriesPage,
  type ServerAddress,
  type ServerResult,
  type Session,
  type SignInRequest,
  type SpkiPin,
  type StoredSession,
  type UserItemState,
} from "@stationbreak/core";

import { ApiClient, type SignInKind } from "./apiClient";
import { Authenticator } from "./authenticator";
import { MediaCalls } from "./mediaCalls";
import { createProbe, type Probe } from "./probe";
import {
  DEFAULT_QUICK_CONNECT_LIMITS,
  runQuickConnect,
  type QuickConnectClock,
  type QuickConnectLimits,
} from "./quickConnect";
import type { RawTransport } from "./rawTransport";

/** What the wiring may set: timeouts, Quick Connect limits and clock, and how a certificate pin is honoured. */
export interface JellyfinMediaServerOptions {
  /** Bounds each request, in milliseconds. */
  readonly timeoutMs?: number;
  readonly quickConnectLimits?: QuickConnectLimits;
  readonly quickConnectClock?: QuickConnectClock;
  /**
   * Lets Quick Connect sign-in go through a transport that follows redirects, over an `https` address only and only
   * when the transport is shown to strip `Authorization` and report redirects. `https` covers only the first hop: a
   * following transport can 307 the body to an `http` target (accepted residual, issue #46). Default false. Password sign-in is never affected: it needs a transport that refuses redirects.
   */
  readonly allowBodySecretOverHttpsOnly?: boolean;
  /**
   * DEBUG BUILDS ONLY (issue #46), default false: lets password sign-in go over `http` to the literal host `10.0.2.2`
   * (the Vega Virtual Device's address for the development host, any port) and to no other address, through a transport
   * that follows redirects. See `ApiClientOptions.debugPasswordSignInToEmulatorHost`. A release build never sets it.
   */
  readonly debugPasswordSignInToEmulatorHost?: boolean;
  /** DEBUG BUILDS ONLY (issue #46), default false: see ApiClientOptions.debugPasswordSignInToPrivateIpv4. */
  readonly debugPasswordSignInToPrivateIpv4?: boolean;
  /**
   * How `trust` pins a certificate. Pinning needs a TLS layer the platform's `fetch` does not offer, so the wiring
   * that has one supplies it here; without it `trust` fails and nothing is ever pinned.
   */
  readonly trust?: (
    input: string,
    pin: SpkiPin,
  ) => Promise<ServerResult<ResolvedServer>>;
}

/**
 * The Jellyfin implementation of the `MediaServer` port: the probe, the authenticator, Quick Connect and the media
 * calls composed over one transport, one device id provider and one client identity (a port of
 * `JellyfinMediaServer.kt`). It holds no logic of its own; every method hands over to the piece that does it.
 *
 * What a call may be sent through is decided per call by `ApiClient`, from the transport's flags and where the call's
 * secret lives; a call the transport can't carry fails with `TransportUnsafe` before anything is sent. Token calls (the
 * token in `Authorization`) need a transport that refuses redirects or one that is shown to strip `Authorization` on
 * a cross-origin redirect and to report it. Password sign-in needs a transport that refuses redirects (the debug-only
 * `debugPasswordSignInToEmulatorHost` excepted: `http` to `10.0.2.2` only). Quick Connect
 * sign-in needs that too, or `allowBodySecretOverHttpsOnly`, an `https` address and a strip-and-report transport. Any redirect is `Redirected`, and a
 * redirected token call makes the client verify the server again.
 */
export class JellyfinMediaServer implements MediaServer {
  private readonly probe: Probe;
  private readonly api: ApiClient;
  private readonly authenticator: Authenticator;
  private readonly media: MediaCalls;
  private readonly options: JellyfinMediaServerOptions;

  constructor(
    transport: RawTransport,
    deviceIds: DeviceIdProvider,
    identity: ClientIdentity,
    options: JellyfinMediaServerOptions = {},
  ) {
    this.options = options;
    this.probe = createProbe(transport, options.timeoutMs);
    this.api = new ApiClient(
      transport,
      this.probe,
      deviceIds,
      identity,
      options.timeoutMs,
      {
        allowBodySecretOverHttpsOnly: options.allowBodySecretOverHttpsOnly,
        debugPasswordSignInToEmulatorHost:
          options.debugPasswordSignInToEmulatorHost,
        debugPasswordSignInToPrivateIpv4:
          options.debugPasswordSignInToPrivateIpv4,
      },
    );
    this.authenticator = new Authenticator(this.probe, this.api);
    this.media = new MediaCalls(this.api);
  }

  discover(input: string): Promise<ServerResult<ResolvedServer>> {
    return this.probe.discover(input);
  }

  connect(
    address: ServerAddress,
    acknowledgement: CleartextAcknowledgement | null = null,
  ): Promise<ServerResult<ResolvedServer>> {
    return this.probe.connect(address, acknowledgement);
  }

  trust(input: string, pin: SpkiPin): Promise<ServerResult<ResolvedServer>> {
    const trust = this.options.trust;
    if (trust === undefined) {
      // No TLS layer to pin with: nothing is trusted, and nothing is stored.
      return Promise.resolve(failure({ kind: "Unknown", causes: [] }));
    }
    return trust(input, pin);
  }

  /**
   * Whether sign-in of `kind` may be sent to `address` at all, decided from the transport's flags and the options, with
   * nothing sent. A screen asks this before it offers a sign-in; `signIn` and `quickConnect` ask it again.
   */
  signInAllowed(address: ServerAddress, kind: SignInKind): boolean {
    return this.api.signInAllowed(address, kind);
  }

  signIn(request: SignInRequest): Promise<ServerResult<Session>> {
    return this.authenticator.signIn(request);
  }

  resume(stored: StoredSession): Promise<ServerResult<Session>> {
    return this.authenticator.resume(stored);
  }

  /**
   * Drops this client's binding of `session`'s token without telling the server: for a resumed session the app
   * decided not to hold (issue #60, a superseded restore). The token stays valid on the server and in the store; a
   * later call with it verifies the server again first. Sends nothing.
   */
  forget(session: Session): void {
    this.api.forget(session);
  }

  quickConnect(
    address: ServerAddress,
    acknowledgement: CleartextAcknowledgement | null = null,
  ): AsyncIterable<QuickConnectState> {
    return runQuickConnect(
      this.authenticator,
      this.api,
      address,
      acknowledgement,
      this.options.quickConnectLimits ?? DEFAULT_QUICK_CONNECT_LIMITS,
      this.options.quickConnectClock,
    );
  }

  revoke(session: Session): Promise<ServerResult<void>> {
    return this.authenticator.revoke(session);
  }

  libraries(session: Session): Promise<ServerResult<readonly Library[]>> {
    return this.media.libraries(session);
  }

  existingLibraryIds(
    session: Session,
    candidates: ReadonlySet<ItemId>,
  ): Promise<ServerResult<ReadonlySet<ItemId>>> {
    return this.media.existingLibraryIds(session, candidates);
  }

  items(
    session: Session,
    library: Library,
    startIndex: number,
    limit: number,
  ): Promise<ServerResult<ItemPage>> {
    return this.media.items(session, library, startIndex, limit);
  }

  libraryItems(
    session: Session,
    library: Library,
    startIndex: number,
    limit: number,
    changedSince: Instant | null = null,
  ): Promise<ServerResult<LibraryItemsPage>> {
    return this.media.libraryItems(
      session,
      library,
      startIndex,
      limit,
      changedSince,
    );
  }

  libraryItemIds(
    session: Session,
    library: Library,
    startIndex: number,
    limit: number,
  ): Promise<ServerResult<ItemIdPage>> {
    return this.media.libraryItemIds(session, library, startIndex, limit);
  }

  librarySeries(
    session: Session,
    library: Library,
    startIndex: number,
    limit: number,
    changedSince: Instant | null = null,
  ): Promise<ServerResult<SeriesPage>> {
    return this.media.librarySeries(
      session,
      library,
      startIndex,
      limit,
      changedSince,
    );
  }

  librarySeriesIds(
    session: Session,
    library: Library,
    startIndex: number,
    limit: number,
  ): Promise<ServerResult<ItemIdPage>> {
    return this.media.librarySeriesIds(session, library, startIndex, limit);
  }

  seriesById(
    session: Session,
    id: ItemId,
  ): Promise<ServerResult<SeriesInfo | null>> {
    return this.media.seriesById(session, id);
  }

  collections(
    session: Session,
    startIndex: number,
    limit: number,
    changedSince: Instant | null = null,
  ): Promise<ServerResult<CollectionPage>> {
    return this.media.collections(session, startIndex, limit, changedSince);
  }

  collectionIds(
    session: Session,
    startIndex: number,
    limit: number,
  ): Promise<ServerResult<ItemIdPage>> {
    return this.media.collectionIds(session, startIndex, limit);
  }

  collectionMembers(
    session: Session,
    collection: ItemId,
    startIndex: number,
    limit: number,
  ): Promise<ServerResult<CollectionMemberPage>> {
    return this.media.collectionMembers(session, collection, startIndex, limit);
  }

  /**
   * The bytes of a playlist or segment `url` of the session's own server, fetched as the signed-in user. See
   * [ApiClient.sendAuthorizedBytes] for every rule it enforces.
   */
  authorizedBytes(
    session: Session,
    url: string,
    options: { readonly item: ItemId; readonly maxBytes?: number },
  ): Promise<ServerResult<Uint8Array>> {
    return this.api.sendAuthorizedBytes(session, url, options);
  }

  playbackInfo(
    session: Session,
    item: ItemId,
    request: PlaybackRequest,
  ): Promise<ServerResult<PlaybackInfo>> {
    return this.media.playbackInfo(session, item, request);
  }

  stopEncoding(
    session: Session,
    playSession: PlaySessionId,
  ): Promise<ServerResult<void>> {
    return this.media.stopEncoding(session, playSession);
  }

  reportStart(
    session: Session,
    report: PlaybackReport,
    signal?: AbortSignal,
  ): Promise<ServerResult<void>> {
    return this.media.reportStart(session, report, signal);
  }

  reportProgress(
    session: Session,
    report: PlaybackReport,
    signal?: AbortSignal,
  ): Promise<ServerResult<void>> {
    return this.media.reportProgress(session, report, signal);
  }

  reportStopped(
    session: Session,
    report: PlaybackReport,
    failed = false,
    signal?: AbortSignal,
  ): Promise<ServerResult<void>> {
    return this.media.reportStopped(session, report, failed, signal);
  }

  userData(
    session: Session,
    itemId: ItemId,
    signal?: AbortSignal,
  ): Promise<ServerResult<UserItemState>> {
    return this.media.userData(session, itemId, signal);
  }

  itemDetails(
    session: Session,
    itemId: ItemId,
  ): Promise<ServerResult<ItemDetails>> {
    return this.media.itemDetails(session, itemId);
  }

  markPlayed(
    session: Session,
    itemId: ItemId,
    signal?: AbortSignal,
  ): Promise<ServerResult<void>> {
    return this.media.markPlayed(session, itemId, signal);
  }
}
