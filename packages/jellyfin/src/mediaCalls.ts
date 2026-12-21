// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  MAX_LOGO_BYTES,
  MAX_PAGE_SIZE,
  failure,
  imageMimeOf,
  itemId,
  normaliseId,
  ok,
  playbackInfo,
  type Instant,
  type ItemDetails,
  type ItemLogo,
  type PlaySessionId,
  type ItemId,
  type PlaybackInfo,
  type PlaybackReport,
  type PlaybackRequest,
  type UserItemState,
  type ItemIdPage,
  type CollectionMemberPage,
  type CollectionPage,
  type ItemPage,
  type LibraryItemsPage,
  type Library,
  type SeriesInfo,
  type SeriesPage,
  type ServerResult,
  type Session,
} from "@stationbreak/core";

import {
  deleteEndpoint,
  getEndpoint,
  postEndpoint,
  type ApiClient,
} from "./apiClient";
import { playbackInfoBody } from "./deviceProfile";
import { HlsUrls } from "./hlsUrls";
import { decodeIdsPage, decodeItemsPage } from "./itemWire";
import { decodeItemDetails } from "./detailsWire";
import { decodePlaybackInfo } from "./playbackWire";
import { decodeUserData, reportBody } from "./reportWire";
import {
  decodeCollectionMembersPage,
  decodeCollectionsPage,
  decodeSeries,
  decodeSeriesPage,
} from "./seriesWire";
import { decodeItemIds, decodeLibraries } from "./wire";

/** The video kinds the cache holds: never series, seasons, folders or collections. */
const CACHED_TYPES = "Movie,Episode,Video,MusicVideo";

/** The optional fields the cache needs (the ones every item sends are not asked for). */
const ITEM_FIELDS =
  "DateCreated,PremiereDate,Genres,Tags,Studios,ParentId,ProviderIds";

/** The tallest logo the server is asked for (Fire `MAX_LOGO_HEIGHT`), and the characters of a safe image tag. */
const MAX_LOGO_HEIGHT = 1024;
const TAG = /^[A-Za-z0-9_-]{1,64}$/;

/** The series calls: only Series, never an episode, and the fields a rule matches on (the rating and name come anyway). */
const SERIES_TYPE = "Series";
const SERIES_FIELDS = "Genres,Tags,Studios,ProviderIds";

/** The collection calls: BoxSets, read for their ID, name and type only (no images, no user data, no fields). */
const BOX_SET_TYPE = "BoxSet";

/** What the ID listings leave out: images and user data are most of an item's bytes and are never read. */
const ID_ONLY: Query = [
  ["enableImages", "false"],
  ["enableUserData", "false"],
];

/** The collection calls also send the item calls' flag, so "group movies into collections" can't hide a member. */
const NO_EXTRAS: Query = [...ID_ONLY, ["collapseBoxSetItems", "false"]];

type Query = readonly (readonly [string, string])[];

/** A bad paging argument is a caller bug: rejected before any request. */
function checkPaging(startIndex: number, limit: number): void {
  if (!Number.isInteger(startIndex) || startIndex < 0) {
    throw new RangeError("startIndex can't be negative");
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
    throw new RangeError(`limit must be 1 to ${MAX_PAGE_SIZE}`);
  }
}

/** The moment as UTC text with millisecond precision, as fine as the server reads. */
function utcMillis(at: Instant): string {
  const millis = Number(at);
  // A Date holds at most 8.64e15 ms either side of the epoch; anything else is a caller bug.
  if (!Number.isFinite(millis) || Math.abs(millis) > 8.64e15) {
    throw new RangeError("changedSince is out of range");
  }
  return new Date(millis).toISOString();
}

/** The total for a page: required on the first page, never asked for (so null) after it. */
function firstPageTotal(
  startIndex: number,
  total: number | null,
):
  | { readonly ok: true; readonly total: number | null }
  | { readonly ok: false } {
  if (startIndex !== 0) return { ok: true, total: null };
  return total === null ? { ok: false } : { ok: true, total };
}

/** How many IDs one existence question carries, so the request line stays short. */
const IDS_PER_REQUEST = 50;

/**
 * The libraries and items calls (ADR-0005, R2). Every call goes through [ApiClient.sendAuthorized], so the cleartext
 * gate, the token binding and the no-redirect rule apply as they do to sign-in. Answers are untrusted: they are read
 * leniently, and an entry whose ID is not an ID fails the whole answer as `NotJellyfin` (the safer reading for an existence check), and no
 * server text is kept in an error.
 */
export class MediaCalls {
  constructor(private readonly api: ApiClient) {}

  /**
   * The video-capable libraries (`GET /UserViews`). `includeHidden`: a library hidden from the server's home screen is
   * still listed, because hiding it there is a display setting and a listing that left it out would read as the
   * library going missing.
   */
  async libraries(session: Session): Promise<ServerResult<readonly Library[]>> {
    const answer = await this.api.sendAuthorized(
      session,
      getEndpoint("UserViews", [["includeHidden", "true"]]),
    );
    return answer.kind === "ok" ? decodeLibraries(answer.value) : answer;
  }

  /**
   * Which of `candidates` the server still has, asked by ID, whatever the kind or the user's view settings. Nothing but
   * the IDs is read from an answer, and only an ID that was asked about is returned (as the caller spelled it).
   */
  async existingLibraryIds(
    session: Session,
    candidates: ReadonlySet<ItemId>,
  ): Promise<ServerResult<ReadonlySet<ItemId>>> {
    const byCanonical = new Map<string, ItemId[]>();
    for (const candidate of candidates) {
      const normal = normaliseId(candidate.value);
      // A candidate that is not an ID can't exist on the server, and is not sent.
      if (normal !== null) {
        byCanonical.set(normal, [
          ...(byCanonical.get(normal) ?? []),
          candidate,
        ]);
      }
    }
    const asked = [...byCanonical.keys()];
    const found = new Set<ItemId>();
    for (let from = 0; from < asked.length; from += IDS_PER_REQUEST) {
      const chunk = asked.slice(from, from + IDS_PER_REQUEST);
      const answer = await this.api.sendAuthorized(
        session,
        getEndpoint("Items", [
          ["userId", session.userId.value],
          ["ids", chunk.join(",")],
          ["limit", String(chunk.length)],
          ["enableTotalRecordCount", "false"],
          ["enableImages", "false"],
          ["enableUserData", "false"],
        ]),
      );
      if (answer.kind !== "ok") return failure(answer.error);
      const ids = decodeItemIds(answer.value);
      if (ids.kind !== "ok") return failure(ids.error);
      for (const id of ids.value) {
        // Every spelling of an ID that was asked about in this request counts as found.
        if (!chunk.includes(id)) continue;
        for (const candidate of byCanonical.get(id) ?? []) found.add(candidate);
      }
    }
    return ok(found);
  }

  /** One page of `library`'s direct children, from `startIndex` with at most `limit` items (1 to [MAX_PAGE_SIZE]). */
  async items(
    session: Session,
    library: Library,
    startIndex: number,
    limit: number,
  ): Promise<ServerResult<ItemPage>> {
    checkPaging(startIndex, limit);
    const query: Query = [
      ["parentId", library.id],
      ["startIndex", String(startIndex)],
      ["limit", String(limit)],
      ["sortBy", "SortName"],
      ["sortOrder", "Ascending"],
      ["collapseBoxSetItems", "false"],
    ];
    const answer = await this.api.sendAuthorized(
      session,
      getEndpoint("Items", query),
    );
    if (answer.kind !== "ok") return failure(answer.error);
    const page = decodeItemsPage(answer.value);
    if (page.kind !== "ok") return failure(page.error);
    return ok({
      totalCount: page.value.totalCount ?? 0,
      startIndex: page.value.startIndex,
      items: page.value.items,
    });
  }

  /** One page of every video item under `library`, at any depth, in a stable total order, for the library cache. */
  async libraryItems(
    session: Session,
    library: Library,
    startIndex: number,
    limit: number,
    changedSince: Instant | null = null,
  ): Promise<ServerResult<LibraryItemsPage>> {
    const query: Query = [
      ...recursiveQuery(library, startIndex, limit, CACHED_TYPES),
      ["fields", ITEM_FIELDS],
      ...(changedSince === null
        ? []
        : ([["minDateLastSaved", utcMillis(changedSince)]] as Query)),
    ];
    const answer = await this.api.sendAuthorized(
      session,
      getEndpoint("Items", query),
    );
    if (answer.kind !== "ok") return failure(answer.error);
    const page = decodeItemsPage(answer.value);
    if (page.kind !== "ok") return failure(page.error);
    const total = firstPageTotal(startIndex, page.value.totalCount);
    if (!total.ok) return failure({ kind: "ServerError", causes: [] });
    return ok({
      startIndex,
      totalCount: total.total,
      items: page.value.items,
    });
  }

  /** One page of the IDs of the items `libraryItems` returns, and nothing else, for finding what the server dropped. */
  async libraryItemIds(
    session: Session,
    library: Library,
    startIndex: number,
    limit: number,
  ): Promise<ServerResult<ItemIdPage>> {
    const query: Query = [
      ...recursiveQuery(library, startIndex, limit, CACHED_TYPES),
      ["enableImages", "false"],
      ["enableUserData", "false"],
    ];
    const answer = await this.api.sendAuthorized(
      session,
      getEndpoint("Items", query),
    );
    if (answer.kind !== "ok") return failure(answer.error);
    const page = decodeIdsPage(answer.value);
    if (page.kind !== "ok") return failure(page.error);
    const total = firstPageTotal(startIndex, page.value.totalCount);
    if (!total.ok) return failure({ kind: "ServerError", causes: [] });
    return ok({ startIndex, totalCount: total.total, ids: page.value.ids });
  }

  /** One page of a library's series for the cache (only Series, with the fields a rule matches on). */
  async librarySeries(
    session: Session,
    library: Library,
    startIndex: number,
    limit: number,
    changedSince: Instant | null = null,
  ): Promise<ServerResult<SeriesPage>> {
    const query: Query = [
      ...recursiveQuery(library, startIndex, limit, SERIES_TYPE),
      ["fields", SERIES_FIELDS],
      ...changedSinceQuery(changedSince),
    ];
    const answer = await this.api.sendAuthorized(
      session,
      getEndpoint("Items", query),
    );
    if (answer.kind !== "ok") return failure(answer.error);
    const page = decodeSeriesPage(answer.value);
    if (page.kind !== "ok") return failure(page.error);
    if (page.value.series.length > limit) return tooMany();
    const total = firstPageTotal(startIndex, page.value.totalCount);
    if (!total.ok) return failure({ kind: "ServerError", causes: [] });
    return ok({
      startIndex,
      totalCount: total.total,
      series: page.value.series,
    });
  }

  /** One page of the IDs of the series `librarySeries` returns, and nothing else. */
  async librarySeriesIds(
    session: Session,
    library: Library,
    startIndex: number,
    limit: number,
  ): Promise<ServerResult<ItemIdPage>> {
    return this.idPage(
      session,
      [...recursiveQuery(library, startIndex, limit, SERIES_TYPE), ...ID_ONLY],
      startIndex,
    );
  }

  /**
   * One series by its ID as the signed-in user. A by-ID read still answers for a series the list queries collapse
   * away. A 404, an item of another type, or an ID that is not an ID is "no such series" (null). A 404 can also come
   * from a wrong proxy path, so a caller must not drop cached data on null alone (the reference reads it the same way).
   */
  async seriesById(
    session: Session,
    id: ItemId,
  ): Promise<ServerResult<SeriesInfo | null>> {
    const normal = normaliseId(id.value);
    if (normal === null) return ok(null);
    const answer = await this.api.sendAuthorized(
      session,
      getEndpoint(`Items/${normal}`, [
        ["userId", session.userId.value],
        ["fields", SERIES_FIELDS],
      ]),
    );
    if (answer.kind !== "ok") {
      return answer.error.kind === "NotFound"
        ? ok(null)
        : failure(answer.error);
    }
    const series = decodeSeries(answer.value);
    // The answer must be about the series that was asked for: a server that answers for another id would make the
    // caller refresh one series and store another.
    if (
      series.kind === "ok" &&
      series.value !== null &&
      series.value.id !== normal
    ) {
      return failure({ kind: "NotJellyfin", causes: [] });
    }
    return series;
  }

  /** One page of the BoxSets the account can see, in any place (a collection is under no library). */
  async collections(
    session: Session,
    startIndex: number,
    limit: number,
    changedSince: Instant | null = null,
  ): Promise<ServerResult<CollectionPage>> {
    const query: Query = [
      ...boxSetQuery(startIndex, limit),
      ...changedSinceQuery(changedSince),
    ];
    const answer = await this.api.sendAuthorized(
      session,
      getEndpoint("Items", query),
    );
    if (answer.kind !== "ok") return failure(answer.error);
    const page = decodeCollectionsPage(answer.value);
    if (page.kind !== "ok") return failure(page.error);
    if (page.value.collections.length > limit) return tooMany();
    const total = firstPageTotal(startIndex, page.value.totalCount);
    if (!total.ok) return failure({ kind: "ServerError", causes: [] });
    return ok({
      startIndex,
      totalCount: total.total,
      collections: page.value.collections,
    });
  }

  /** One page of the IDs of the BoxSets `collections` returns, and nothing else. */
  async collectionIds(
    session: Session,
    startIndex: number,
    limit: number,
  ): Promise<ServerResult<ItemIdPage>> {
    return this.idPage(session, boxSetQuery(startIndex, limit), startIndex);
  }

  /** One page of a collection's direct members (not recursive: a nested BoxSet would be flattened into the list). */
  async collectionMembers(
    session: Session,
    collection: ItemId,
    startIndex: number,
    limit: number,
  ): Promise<ServerResult<CollectionMemberPage>> {
    const normal = normaliseId(collection.value);
    if (normal === null) throw new RangeError("collection is not an id");
    const query: Query = [
      ["parentId", normal],
      ...pagedQuery(startIndex, limit),
      ...NO_EXTRAS,
    ];
    const answer = await this.api.sendAuthorized(
      session,
      getEndpoint("Items", query),
    );
    if (answer.kind !== "ok") return failure(answer.error);
    const page = decodeCollectionMembersPage(answer.value);
    if (page.kind !== "ok") return failure(page.error);
    if (page.value.members.length > limit) return tooMany();
    const total = firstPageTotal(startIndex, page.value.totalCount);
    if (!total.ok) return failure({ kind: "ServerError", causes: [] });
    return ok({
      startIndex,
      totalCount: total.total,
      members: page.value.members,
    });
  }

  /**
   * What a player needs to start `item` for `request`: its versions (sources), the play session to report under, and
   * the stream URLs (made from ids and the address only; never the server's own URLs). The device profile and the
   * user's id go in the body; the token only in the `Authorization` header. An answer carrying an `ErrorCode` is a
   * server error (the Kotlin answers an ErrorCode before it checks the ids; here a bad id in the same answer is `NotJellyfin`
   * first). An `item` that is not an id is a caller bug (RangeError), as for the paging arguments, and the returned
   * `itemId` is the canonical (32 lower-case hex) spelling of it.
   */
  async playbackInfo(
    session: Session,
    item: ItemId,
    request: PlaybackRequest,
  ): Promise<ServerResult<PlaybackInfo>> {
    const normal = normaliseId(item.value);
    if (normal === null) throw new RangeError("item is not an id");
    const body = playbackInfoBody(request, session.userId);
    const answer = await this.api.sendAuthorized(
      session,
      postEndpoint(`Items/${normal}/PlaybackInfo`, body),
    );
    if (answer.kind !== "ok") return failure(answer.error);
    const info = decodePlaybackInfo(answer.value);
    if (info.kind !== "ok") return failure(info.error);
    if (info.value.errorCode !== null) {
      return failure({ kind: "ServerError", causes: [] });
    }
    const canonical = itemId(normal);
    return ok(
      playbackInfo(
        canonical,
        info.value.playSessionId,
        info.value.sources,
        new HlsUrls(session.address, canonical, info.value.playSessionId),
      ),
    );
  }

  /**
   * Tells the server to stop the transcode it runs for `playSession` and free its files (`DELETE
   * Videos/ActiveEncodings`). The device id comes from the same provider the client signs with, so it names the device
   * the encode was started for. It travels in the query, as the Jellyfin API requires: it is an install identifier,
   * not a credential, but it will show in proxy and server access logs, so it must not be copied into other calls.
   *
   * An encode that is already gone (a 404) counts as success, as in the reference. A 404 can also come from a wrong
   * proxy path or a server without the route, so `ok` is not proof the server freed anything: a caller must not rely
   * on it for more than "nothing more to do from here".
   */
  async stopEncoding(
    session: Session,
    playSession: PlaySessionId,
  ): Promise<ServerResult<void>> {
    let deviceId: string;
    try {
      deviceId = await this.api.deviceId();
    } catch {
      // The provider's message could hold the id: none is kept.
      return failure({ kind: "Unknown", causes: [] });
    }
    const answer = await this.api.sendAuthorized(
      session,
      deleteEndpoint("Videos/ActiveEncodings", [
        ["DeviceId", deviceId],
        ["PlaySessionId", playSession.value],
      ]),
    );
    if (answer.kind === "ok") return ok(undefined);
    return answer.error.kind === "NotFound" ? ok(undefined) : answer;
  }

  /** `POST Sessions/Playing`: playback of the report's item began. */
  reportStart(
    session: Session,
    report: PlaybackReport,
    signal?: AbortSignal,
  ): Promise<ServerResult<void>> {
    return this.report(
      session,
      "Sessions/Playing",
      report,
      true,
      false,
      signal,
    );
  }

  /** `POST Sessions/Playing/Progress`: how far playback has got. */
  reportProgress(
    session: Session,
    report: PlaybackReport,
    signal?: AbortSignal,
  ): Promise<ServerResult<void>> {
    return this.report(
      session,
      "Sessions/Playing/Progress",
      report,
      true,
      false,
      signal,
    );
  }

  /**
   * `POST Sessions/Playing/Stopped`: playback ended at the report's position. The server stores it as the resume point
   * unless `failed` is set, when it leaves the user data alone (see `MediaServer.reportStopped`).
   */
  reportStopped(
    session: Session,
    report: PlaybackReport,
    failed = false,
    signal?: AbortSignal,
  ): Promise<ServerResult<void>> {
    return this.report(
      session,
      "Sessions/Playing/Stopped",
      report,
      false,
      failed,
      signal,
    );
  }

  /** The signed-in user's resume position and played flag for `item` (`GET UserItems/{id}/UserData`). */
  async userData(
    session: Session,
    item: ItemId,
    signal?: AbortSignal,
  ): Promise<ServerResult<UserItemState>> {
    const normal = normaliseId(item.value);
    if (normal === null) throw new RangeError("item is not an id");
    const answer = await this.api.sendAuthorized(
      session,
      getEndpoint(`UserItems/${normal}/UserData`),
      signal,
    );
    return answer.kind === "ok" ? decodeUserData(answer.value) : answer;
  }

  /** Marks `item` played for the signed-in user (`POST UserPlayedItems/{id}`). */
  async markPlayed(
    session: Session,
    item: ItemId,
    signal?: AbortSignal,
  ): Promise<ServerResult<void>> {
    const normal = normaliseId(item.value);
    if (normal === null) throw new RangeError("item is not an id");
    const answer = await this.api.sendAuthorized(
      session,
      postEndpoint(`UserPlayedItems/${normal}`),
      signal,
    );
    return answer.kind === "ok" ? ok(undefined) : answer;
  }

  /**
   * The overview, year, genres and runtime of `item` for the signed-in user (`GET Items/{id}?userId&fields=Overview,Genres,MediaSources`).
   * The overview and genres are untrusted text and come out sanitized.
   */
  async itemDetails(
    session: Session,
    item: ItemId,
  ): Promise<ServerResult<ItemDetails>> {
    const normal = normaliseId(item.value);
    if (normal === null) throw new RangeError("item is not an id");
    const answer = await this.api.sendAuthorized(
      session,
      getEndpoint(`Items/${normal}`, [
        ["userId", session.userId.value],
        ["fields", "Overview,Genres,MediaSources"],
      ]),
    );
    return answer.kind === "ok"
      ? decodeItemDetails(answer.value, item)
      : answer;
  }

  /**
   * The logo image `logo` names, at most `maxHeight` pixels tall (`Items/{owner}/Images/Logo?tag=&maxHeight=`, the height held to 1 to 1024
   * as Fire does). Only a PNG, JPEG, WebP or GIF is answered; anything else, or more than `MAX_LOGO_BYTES`, is `NotJellyfin`.
   */
  async logo(
    session: Session,
    logo: ItemLogo,
    maxHeight: number,
  ): Promise<ServerResult<Uint8Array>> {
    const normal = normaliseId(logo.owner.value);
    if (normal === null || !TAG.test(logo.tag)) {
      return failure({ kind: "NotJellyfin", causes: [] });
    }
    const height = Math.min(
      Math.max(Math.trunc(maxHeight), 1),
      MAX_LOGO_HEIGHT,
    );
    const answer = await this.api.sendAuthorizedImage(
      session,
      getEndpoint(`Items/${normal}/Images/Logo`, [
        ["tag", logo.tag],
        ["maxHeight", String(height)],
      ]),
      MAX_LOGO_BYTES,
    );
    return answer.kind === "ok" && imageMimeOf(answer.value) === null
      ? failure({ kind: "NotJellyfin", causes: [] })
      : answer;
  }

  private async report(
    session: Session,
    path: string,
    report: PlaybackReport,
    withPaused: boolean,
    failed: boolean,
    signal?: AbortSignal,
  ): Promise<ServerResult<void>> {
    const answer = await this.api.sendAuthorized(
      session,
      postEndpoint(path, reportBody(report, withPaused, failed)),
      signal,
    );
    return answer.kind === "ok" ? ok(undefined) : answer;
  }

  private async idPage(
    session: Session,
    query: Query,
    startIndex: number,
  ): Promise<ServerResult<ItemIdPage>> {
    const answer = await this.api.sendAuthorized(
      session,
      getEndpoint("Items", query),
    );
    if (answer.kind !== "ok") return failure(answer.error);
    const page = decodeIdsPage(answer.value);
    if (page.kind !== "ok") return failure(page.error);
    const total = firstPageTotal(startIndex, page.value.totalCount);
    if (!total.ok) return failure({ kind: "ServerError", causes: [] });
    return ok({ startIndex, totalCount: total.total, ids: page.value.ids });
  }
}

/** A page with more rows than the limit that was asked for is not a Jellyfin answer. */
function tooMany(): ServerResult<never> {
  return failure({ kind: "NotJellyfin", causes: [] });
}

/** `minDateLastSaved` as UTC text when a changed-since moment is given. */
function changedSinceQuery(changedSince: Instant | null): Query {
  return changedSince === null
    ? []
    : [["minDateLastSaved", utcMillis(changedSince)]];
}

/** The paging every call shares; the total is asked for on the first page only. */
function pagedQuery(startIndex: number, limit: number): Query {
  checkPaging(startIndex, limit);
  return [
    ["sortBy", "SortName"],
    ["sortOrder", "Ascending"],
    ["startIndex", String(startIndex)],
    ["limit", String(limit)],
    ["enableTotalRecordCount", String(startIndex === 0)],
  ];
}

/** Every BoxSet the account can see: no `parentId`, because a collection is under no library. */
function boxSetQuery(startIndex: number, limit: number): Query {
  return [
    ["recursive", "true"],
    ["includeItemTypes", BOX_SET_TYPE],
    ...pagedQuery(startIndex, limit),
    ...NO_EXTRAS,
  ];
}

/** The query every cache call shares: recursive under `library`, one set of types, then the paging. */
function recursiveQuery(
  library: Library,
  startIndex: number,
  limit: number,
  types: string,
): Query {
  checkPaging(startIndex, limit);
  return [
    ["parentId", library.id],
    ["recursive", "true"],
    ["includeItemTypes", types],
    ["collapseBoxSetItems", "false"],
    ["sortBy", "SortName"],
    ["sortOrder", "Ascending"],
    ["startIndex", String(startIndex)],
    ["limit", String(limit)],
    ["enableTotalRecordCount", String(startIndex === 0)],
  ];
}
