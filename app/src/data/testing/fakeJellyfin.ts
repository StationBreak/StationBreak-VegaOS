import type {
  RawRequest,
  RawResponse,
  RawTransport,
} from "@stationbreak/jellyfin";

// A fake Jellyfin 12 server behind the client's `RawTransport` seam, for Jest. Synthetic data only: made-up ids, names and
// a made-up host. It answers by path and query like the real routes the client calls, pages `Items` by `startIndex` and
// `limit`, and records every request (so a test can look for a token where it must not be).

export const HOST = "media.example";
export const BASE = `https://${HOST}`;
export const SERVER_ID = "0123456789abcdef0123456789abcdef";
export const USER_ID = "a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0";
export const SYNTHETIC_USER = "synthetic-user";
export const SYNTHETIC_PASSWORD = "synthetic-password";
export const SYNTHETIC_TOKEN = "synthetic-token-0001";

export function hex(n: number): string {
  return n.toString(16).padStart(32, "0");
}

const TICKS_PER_MINUTE = 600_000_000;

export interface FakeLibrary {
  readonly id: string;
  readonly name: string;
  readonly collectionType: string;
  readonly items: readonly Record<string, unknown>[];
  readonly series: readonly Record<string, unknown>[];
}

export interface FakeCollection {
  readonly id: string;
  readonly name: string;
  readonly members: readonly { id: string; type: string }[];
}

export interface FakeContent {
  readonly libraries: readonly FakeLibrary[];
  readonly collections: readonly FakeCollection[];
}

function movie(n: number, library: string): Record<string, unknown> {
  return {
    Id: hex(1000 + n),
    Name: `Synthetic Movie ${n}`,
    Type: "Movie",
    ParentId: library,
    RunTimeTicks: (80 + (n % 40)) * TICKS_PER_MINUTE,
    DateCreated: "2024-03-01T10:00:00.0000000Z",
    ProductionYear: 1980 + (n % 40),
    OfficialRating: n % 3 === 0 ? "PG" : "R",
    Genres: n % 2 === 0 ? ["Comedy"] : ["Drama"],
    Tags: [],
  };
}

function episode(
  n: number,
  library: string,
  series: string,
  season: number,
  number: number,
): Record<string, unknown> {
  return {
    Id: hex(5000 + n),
    Name: `Synthetic Episode ${n}`,
    Type: "Episode",
    ParentId: hex(9000 + season),
    SeriesId: series,
    SeasonId: hex(9000 + season),
    ParentIndexNumber: season,
    IndexNumber: number,
    RunTimeTicks: 22 * TICKS_PER_MINUTE,
    DateCreated: "2024-04-01T10:00:00.0000000Z",
    OfficialRating: "TV-PG",
    Genres: ["Comedy"],
    Tags: [],
  };
}

/**
 * Two libraries: `movieCount` movies, and a few series of episodes (`seriesCount` x `episodesPerSeries`), so a normal size
 * needs more than one page of the client's 200. One box set holds the first two movies. Plus a few entries the snapshot
 * must leave out: a movie with no runtime, and a "Video" kind.
 */
export function syntheticContent(
  movieCount = 230,
  seriesCount = 4,
  episodesPerSeries = 60,
): FakeContent {
  const movies = hex(0xa1);
  const shows = hex(0xa2);
  const movieItems: Record<string, unknown>[] = [];
  for (let n = 0; n < movieCount; n++) movieItems.push(movie(n, movies));
  movieItems.push({
    ...movie(9999, movies),
    Id: hex(0xdead01),
    RunTimeTicks: 0,
  });
  movieItems.push({ ...movie(9998, movies), Id: hex(0xdead02), Type: "Video" });
  const seriesItems: Record<string, unknown>[] = [];
  const episodeItems: Record<string, unknown>[] = [];
  let e = 0;
  for (let s = 0; s < seriesCount; s++) {
    const id = hex(7000 + s);
    seriesItems.push({
      Id: id,
      Name: `Synthetic Show ${s}`,
      Type: "Series",
      OfficialRating: "TV-14",
      Genres: ["Drama"],
      Tags: [],
    });
    for (let k = 0; k < episodesPerSeries; k++) {
      episodeItems.push(
        episode(e++, shows, id, 1 + Math.floor(k / 20), 1 + (k % 20)),
      );
    }
  }
  return {
    libraries: [
      {
        id: movies,
        name: "Synthetic Films",
        collectionType: "movies",
        items: movieItems,
        series: [],
      },
      {
        id: shows,
        name: "Synthetic Shows",
        collectionType: "tvshows",
        items: episodeItems,
        series: seriesItems,
      },
    ],
    collections: [
      {
        id: hex(0xb1),
        name: "Synthetic Box",
        members: [
          { id: hex(1000), type: "Movie" },
          { id: hex(1001), type: "Movie" },
        ],
      },
    ],
  };
}

export type Mode =
  | "ok"
  | "unreachable"
  /** Every request is answered with a 302. */
  | "redirect"
  /** Only the sign-in answers with a 307 (a body-forwarding redirect). */
  | "redirect-sign-in";

export interface FakeOptions {
  readonly content?: FakeContent;
  /** The series `Items/{id}` answers with; any other id is not found. */
  readonly lookups?: readonly Record<string, unknown>[];
  /** Answer every `Items/{id}` call with this status instead. */
  readonly lookupStatus?: number;
  readonly mode?: Mode;
  /** Whether the transport says it refuses redirects (false on Vega's `fetch`, true for the contract's happy path). */
  readonly refusesRedirects?: boolean;
  readonly stripsAuthorization?: boolean;
  /** On a following transport, where every answer says it ended (default: the URL asked for). */
  readonly endsAt?: string | null;
  /** Fail the collections calls with a 500. */
  readonly collectionsFail?: boolean;
  /** Fail `Items` calls for series with a 401 (as a token that expired mid-load). */
  readonly seriesFail?: boolean;
}

function reply(status: number, body: unknown, location?: string): RawResponse {
  return {
    kind: "response",
    status,
    location: location ?? null,
    body: typeof body === "string" ? body : JSON.stringify(body),
  };
}

export class FakeJellyfin implements RawTransport {
  readonly refusesRedirects: boolean;
  readonly redirectsStripAuthorizationAndAreReported: boolean;
  readonly requests: RawRequest[] = [];
  private readonly content: FakeContent;
  private readonly options: FakeOptions;

  constructor(options: FakeOptions = {}) {
    this.options = options;
    this.content = options.content ?? syntheticContent();
    this.refusesRedirects = options.refusesRedirects ?? true;
    this.redirectsStripAuthorizationAndAreReported =
      options.stripsAuthorization ?? false;
  }

  /** The paths asked for, in order. */
  get paths(): string[] {
    return this.requests.map((r) => new URL(r.url).pathname);
  }

  send(request: RawRequest): Promise<RawResponse> {
    this.requests.push(request);
    const answer = this.answer(request);
    // A following transport says where the answer came from: here, always the URL asked for (or `endsAt`).
    return Promise.resolve(
      answer.kind === "response" && !this.refusesRedirects
        ? {
            ...answer,
            finalUrl:
              this.options.endsAt === undefined
                ? request.url
                : this.options.endsAt,
          }
        : answer,
    );
  }

  private answer(request: RawRequest): RawResponse {
    const mode = this.options.mode ?? "ok";
    if (mode === "unreachable") return { kind: "failure", why: "refused" };
    const url = new URL(request.url);
    if (mode === "redirect") return reply(302, "", `${BASE}/elsewhere`);
    const path = url.pathname;
    if (path === "/System/Info/Public") {
      return reply(200, {
        ServerName: "Synthetic",
        Version: "12.0.0",
        Id: SERVER_ID,
        ProductName: "Jellyfin Server",
        StartupWizardCompleted: true,
      });
    }
    if (path === "/Users/AuthenticateByName") {
      if (mode === "redirect-sign-in") return reply(307, "", `${BASE}/other`);
      const body = JSON.parse(request.body ?? "{}") as {
        Username?: string;
        Pw?: string;
      };
      if (body.Username !== SYNTHETIC_USER || body.Pw !== SYNTHETIC_PASSWORD) {
        return reply(401, "");
      }
      return reply(200, {
        User: { Id: USER_ID, Policy: { IsAdministrator: false } },
        AccessToken: SYNTHETIC_TOKEN,
        ServerId: SERVER_ID,
      });
    }
    if (path === "/Sessions/Logout") return reply(204, "");
    if (!(request.headers.Authorization ?? "").includes(SYNTHETIC_TOKEN)) {
      return reply(401, "");
    }
    if (path === "/Users/Me") {
      return reply(200, { Id: USER_ID, Policy: { IsAdministrator: false } });
    }
    if (path === "/UserViews") {
      return reply(200, {
        Items: this.content.libraries.map((l) => ({
          Id: l.id,
          Name: l.name,
          CollectionType: l.collectionType,
        })),
      });
    }
    if (path === "/Items") return this.items(url.searchParams);
    const one = /^\/Items\/([^/]+)$/.exec(path);
    if (one !== null) return this.item(one[1]!);
    return reply(404, "");
  }

  // One series by its own id, as the server answers for a series its library listing leaves out.
  private item(id: string): RawResponse {
    if (this.options.lookupStatus !== undefined) {
      return reply(this.options.lookupStatus, "");
    }
    const found = this.options.lookups?.find((l) => l.Id === id);
    return found === undefined ? reply(404, "") : reply(200, found);
  }

  private page(
    all: readonly Record<string, unknown>[],
    query: URLSearchParams,
  ): RawResponse {
    const start = Number(query.get("startIndex") ?? "0");
    const limit = Number(query.get("limit") ?? "100");
    return reply(200, {
      Items: all.slice(start, start + limit),
      TotalRecordCount: all.length,
      StartIndex: start,
    });
  }

  private items(query: URLSearchParams): RawResponse {
    const types = query.get("includeItemTypes") ?? "";
    const parent = query.get("parentId");
    if (types === "BoxSet") {
      if (this.options.collectionsFail === true) return reply(500, "");
      return this.page(
        this.content.collections.map((c) => ({
          Id: c.id,
          Name: c.name,
          Type: "BoxSet",
        })),
        query,
      );
    }
    const collection = this.content.collections.find((c) => c.id === parent);
    if (collection !== undefined) {
      if (this.options.collectionsFail === true) return reply(500, "");
      return this.page(
        collection.members.map((m) => ({ Id: m.id, Type: m.type })),
        query,
      );
    }
    const library = this.content.libraries.find((l) => l.id === parent);
    if (library === undefined) return reply(404, "");
    if (types === "Series") {
      if (this.options.seriesFail === true) return reply(401, "");
      return this.page(library.series, query);
    }
    return this.page(library.items, query);
  }
}
