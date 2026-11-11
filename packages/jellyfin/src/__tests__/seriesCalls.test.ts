import {
  AccessToken,
  canonicalIdOrNull,
  type CanonicalId,
  type Library,
  clientIdentity,
  serverAddress,
  serverId,
  itemId,
  storedSession,
  type Session,
  userId,
  type ServerAddress,
  type ServerResult,
} from "@stationbreak/core";

import { ApiClient } from "../apiClient";
import { Authenticator } from "../authenticator";
import { MediaCalls } from "../mediaCalls";
import { createProbe, PROBE_ENDPOINT } from "../probe";
import type { RawRequest, RawResponse, RawTransport } from "../rawTransport";

const SERVER_ID = "0123456789abcdef0123456789abcdef";
const SYNTHETIC_TOKEN = "synthetic-token-0001";
const PROBE_URL = `https://media.example/${PROBE_ENDPOINT}`;
const ME_URL = "https://media.example/Users/Me";

function publicInfo(id: string = SERVER_ID): string {
  return JSON.stringify({
    ServerName: "Synthetic",
    Version: "12.0.0",
    Id: id,
    ProductName: "Jellyfin Server",
    StartupWizardCompleted: true,
  });
}

function reply(status: number, body = ""): RawResponse {
  return { kind: "response", status, location: null, body };
}

class Scripted implements RawTransport {
  refusesRedirects = true;
  readonly requests: RawRequest[] = [];
  private readonly queues = new Map<string, RawResponse[]>();

  on(url: string, ...responses: RawResponse[]): void {
    this.queues.set(url, [...(this.queues.get(url) ?? []), ...responses]);
  }

  send(request: RawRequest): Promise<RawResponse> {
    this.requests.push(request);
    // An exact URL wins; otherwise the reply registered for the path alone answers whatever query was sent.
    const bare = request.url.split("?")[0];
    const next = (
      this.queues.get(request.url) ?? this.queues.get(bare)
    )?.shift();
    return Promise.resolve(next ?? { kind: "failure", why: "other" });
  }

  to(url: string): RawRequest[] {
    return this.requests.filter((r) => r.url === url);
  }
}

function secure(): ServerAddress {
  return serverAddress("Https", "media.example", 443);
}

async function signedIn(
  t: Scripted,
): Promise<{ media: MediaCalls; session: Session }> {
  const probe = createProbe(t, 1000);
  const api = new ApiClient(
    t,
    probe,
    { deviceId: () => Promise.resolve("synthetic-device") },
    clientIdentity("StationBreak", "Synthetic TV", "1.0.0"),
    1000,
  );
  t.on(PROBE_URL, reply(200, publicInfo()));
  t.on(ME_URL, reply(200, JSON.stringify({ Id: "user0001", Policy: {} })));
  const resumed = await new Authenticator(probe, api).resume(
    storedSession(
      userId("user0001"),
      new AccessToken(SYNTHETIC_TOKEN),
      serverId(SERVER_ID),
      secure(),
      null,
    ),
  );
  if (resumed.kind !== "ok") throw new Error("setup");
  return { media: new MediaCalls(api), session: resumed.value };
}

function kindOf(result: ServerResult<unknown>): string {
  return result.kind === "ok" ? "ok" : result.error.kind;
}

const LIB_A = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const ID_1 = "11111111111111111111111111111111";
const ID_2 = "22222222222222222222222222222222";
const BASE = "https://media.example/";

/** The query of the only request to the path, as an ordered list. */
function queryOf(t: Scripted, path: string): [string, string][] {
  const hit = t.requests.filter((r) => new URL(r.url).pathname === `/${path}`);
  expect(hit.length).toBe(1);
  return [...new URL(hit[0].url).searchParams.entries()];
}

const lib: Library = {
  id: canonicalIdOrNull(LIB_A) as CanonicalId,
  name: "Shows",
  kind: "TvShows",
};

describe("series calls", () => {
  test("librarySeries asks for Series only, with the fields a rule matches on, and decodes", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(
      `${BASE}Items`,
      reply(
        200,
        JSON.stringify({
          Items: [
            { Id: ID_1, Name: "S", OfficialRating: " ", Genres: ["Drama"] },
          ],
          TotalRecordCount: 1,
        }),
      ),
    );
    const r = await media.librarySeries(session, lib, 0, 20);
    if (r.kind !== "ok") throw new Error(kindOf(r));
    expect(queryOf(t, "Items")).toEqual([
      ["parentId", LIB_A],
      ["recursive", "true"],
      ["includeItemTypes", "Series"],
      ["collapseBoxSetItems", "false"],
      ["sortBy", "SortName"],
      ["sortOrder", "Ascending"],
      ["startIndex", "0"],
      ["limit", "20"],
      ["enableTotalRecordCount", "true"],
      ["fields", "Genres,Tags,Studios,ProviderIds"],
    ]);
    expect(r.value.totalCount).toBe(1);
    expect(r.value.series[0].officialRating).toBe(" ");
    expect(r.value.series[0].genres).toEqual(["Drama"]);
  });

  test("a later page asks for no total and returns none; a first page without one fails", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(
      `${BASE}Items`,
      reply(200, JSON.stringify({ Items: [], TotalRecordCount: 9 })),
    );
    t.requests.length = 0;
    const later = await media.librarySeries(session, lib, 40, 20, 1_000n);
    const q = new Map([
      ...new URL(t.requests.at(-1)?.url ?? BASE).searchParams.entries(),
    ]);
    expect(q.get("enableTotalRecordCount")).toBe("false");
    expect(q.get("minDateLastSaved")).toBe("1970-01-01T00:00:01.000Z");
    if (later.kind !== "ok") throw new Error(kindOf(later));
    expect(later.value.totalCount).toBeNull();
    expect(later.value.startIndex).toBe(40);
  });

  test("a first page with no total fails as ServerError", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(`${BASE}Items`, reply(200, JSON.stringify({ Items: [] })));
    expect(kindOf(await media.librarySeries(session, lib, 0, 20))).toBe(
      "ServerError",
    );
  });

  test("librarySeriesIds reads ids only, no images or user data", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(
      `${BASE}Items`,
      reply(
        200,
        JSON.stringify({ Items: [{ Id: ID_1, Name: 5 }], TotalRecordCount: 1 }),
      ),
    );
    const r = await media.librarySeriesIds(session, lib, 0, 20);
    if (r.kind !== "ok") throw new Error(kindOf(r));
    expect(r.value.ids).toEqual([ID_1]);
    const q = new Map([
      ...new URL(t.requests.at(-1)?.url ?? BASE).searchParams.entries(),
    ]);
    expect(q.get("includeItemTypes")).toBe("Series");
    expect(q.get("enableImages")).toBe("false");
    expect(q.get("enableUserData")).toBe("false");
    expect(q.has("fields")).toBe(false);
  });

  test("seriesById: a series decodes; another type, a 404 and a non-id are null; other failures stay failures", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    const url = `${BASE}Items/${ID_1}`;
    t.on(
      url,
      reply(200, JSON.stringify({ Id: ID_1, Name: "S", Type: "Series" })),
      reply(200, JSON.stringify({ Id: ID_1, Name: "M", Type: "Movie" })),
      reply(404),
      reply(500),
    );
    const a = await media.seriesById(session, itemId(ID_1));
    if (a.kind !== "ok" || a.value === null) throw new Error("expected series");
    expect(a.value.name).toBe("S");
    const sent = t.requests.at(-1)?.url ?? "";
    expect(new URL(sent).searchParams.get("userId")).toBe("user0001");
    expect(new URL(sent).searchParams.get("fields")).toBe(
      "Genres,Tags,Studios,ProviderIds",
    );
    expect(await media.seriesById(session, itemId(ID_1))).toEqual({
      kind: "ok",
      value: null,
    });
    expect(await media.seriesById(session, itemId(ID_1))).toEqual({
      kind: "ok",
      value: null,
    });
    const before = t.requests.length;
    expect(await media.seriesById(session, itemId("not-an-id"))).toEqual({
      kind: "ok",
      value: null,
    });
    expect(t.requests.length).toBe(before);
    expect(kindOf(await media.seriesById(session, itemId(ID_1)))).toBe(
      "ServerError",
    );
  });
});

describe("collection calls", () => {
  test("collections asks for BoxSets with no extras and no parent, and decodes", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(
      `${BASE}Items`,
      reply(
        200,
        JSON.stringify({
          Items: [{ Id: ID_1, Name: "Box" }],
          TotalRecordCount: 1,
        }),
      ),
    );
    const r = await media.collections(session, 0, 20);
    if (r.kind !== "ok") throw new Error(kindOf(r));
    expect(r.value.collections).toEqual([{ id: ID_1, name: "Box" }]);
    expect(r.value.totalCount).toBe(1);
    const q = queryOf(t, "Items");
    const m = new Map(q);
    expect(m.get("includeItemTypes")).toBe("BoxSet");
    expect(m.get("recursive")).toBe("true");
    expect(m.has("parentId")).toBe(false);
    expect(m.has("fields")).toBe(false);
    expect(m.get("enableImages")).toBe("false");
    expect(m.get("enableUserData")).toBe("false");
    expect(m.get("collapseBoxSetItems")).toBe("false");
  });

  test("collectionIds reads ids only", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(
      `${BASE}Items`,
      reply(
        200,
        JSON.stringify({ Items: [{ Id: ID_2 }], TotalRecordCount: 1 }),
      ),
    );
    const r = await media.collectionIds(session, 0, 20);
    if (r.kind !== "ok") throw new Error(kindOf(r));
    expect(r.value.ids).toEqual([ID_2]);
    expect(queryOf(t, "Items")).toEqual([
      ["recursive", "true"],
      ["includeItemTypes", "BoxSet"],
      ["sortBy", "SortName"],
      ["sortOrder", "Ascending"],
      ["startIndex", "0"],
      ["limit", "20"],
      ["enableTotalRecordCount", "true"],
      ["enableImages", "false"],
      ["enableUserData", "false"],
      ["collapseBoxSetItems", "false"],
    ]);
  });

  test("collections: a first page with no total fails as ServerError, a later page returns no total", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(
      `${BASE}Items`,
      reply(200, JSON.stringify({ Items: [] })),
      reply(200, JSON.stringify({ Items: [], TotalRecordCount: 5 })),
    );
    expect(kindOf(await media.collections(session, 0, 20))).toBe("ServerError");
    const later = await media.collections(session, 20, 20);
    if (later.kind !== "ok") throw new Error(kindOf(later));
    expect(later.value.totalCount).toBeNull();
  });

  test("collectionMembers asks for the direct children only, and maps kinds", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(
      `${BASE}Items`,
      reply(
        200,
        JSON.stringify({
          Items: [
            { Id: ID_1, Type: "Movie" },
            { Id: ID_2, Type: "BoxSet" },
            { Id: LIB_A, Type: "Audio" },
            { Id: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" },
          ],
          TotalRecordCount: 4,
        }),
      ),
    );
    const r = await media.collectionMembers(session, itemId(ID_1), 0, 20);
    if (r.kind !== "ok") throw new Error(kindOf(r));
    expect(r.value.members.map((m) => m.kind)).toEqual([
      "Movie",
      "Collection",
      "Other",
      "Other",
    ]);
    const m = new Map(queryOf(t, "Items"));
    expect(m.get("parentId")).toBe(ID_1);
    expect(m.has("recursive")).toBe(false);
    expect(m.has("includeItemTypes")).toBe(false);
    expect(m.get("collapseBoxSetItems")).toBe("false");
  });

  test("bad arguments are rejected before any request", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    const before = t.requests.length;
    const calls = [
      () => media.librarySeries(session, lib, -1, 10),
      () => media.librarySeriesIds(session, lib, 0, 201),
      () => media.collections(session, 0, 0),
      () => media.collectionIds(session, 1.5, 10),
      () => media.collectionMembers(session, itemId(ID_1), 0, 201),
      () => media.collectionMembers(session, itemId("not-an-id"), 0, 10),
    ];
    const failures: number[] = [];
    for (let i = 0; i < calls.length; i++) {
      try {
        await calls[i]();
        failures.push(i);
      } catch (e) {
        if (!(e instanceof RangeError)) failures.push(i);
      }
    }
    expect(failures).toEqual([]);
    expect(t.requests.length).toBe(before);
  });

  test("a wrong-typed entry fails the page as NotJellyfin, with no server text in the error", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(
      `${BASE}Items`,
      reply(
        200,
        JSON.stringify({
          Items: [{ Id: ID_1, Name: "secret-name", Type: 7 }],
          TotalRecordCount: 1,
        }),
      ),
    );
    const r = await media.collectionMembers(session, itemId(ID_1), 0, 20);
    expect(r).toEqual({
      kind: "failure",
      error: { kind: "NotJellyfin", causes: [] },
    });
  });
});

describe("answers that don't fit the question", () => {
  test("seriesById refuses a series with another id", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(
      `${BASE}Items/${ID_1}`,
      reply(200, JSON.stringify({ Id: ID_2, Name: "S", Type: "Series" })),
    );
    expect(await media.seriesById(session, itemId(ID_1))).toEqual({
      kind: "failure",
      error: { kind: "NotJellyfin", causes: [] },
    });
  });

  test("seriesById accepts the same id spelled another way", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(
      `${BASE}Items/${ID_1}`,
      reply(
        200,
        JSON.stringify({
          Id: "11111111-1111-1111-1111-111111111111",
          Type: "Series",
        }),
      ),
    );
    expect(kindOf(await media.seriesById(session, itemId(ID_1)))).toBe("ok");
  });

  test("a page with more rows than the limit fails as NotJellyfin", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    const two = JSON.stringify({
      Items: [
        { Id: ID_1, Name: "a", Type: "Movie" },
        { Id: ID_2, Name: "b", Type: "Movie" },
      ],
      TotalRecordCount: 2,
    });
    t.on(`${BASE}Items`, reply(200, two), reply(200, two), reply(200, two));
    for (const r of [
      await media.librarySeries(session, lib, 0, 1),
      await media.collections(session, 0, 1),
      await media.collectionMembers(session, itemId(ID_1), 0, 1),
    ]) {
      expect(r).toEqual({
        kind: "failure",
        error: { kind: "NotJellyfin", causes: [] },
      });
    }
  });
});
