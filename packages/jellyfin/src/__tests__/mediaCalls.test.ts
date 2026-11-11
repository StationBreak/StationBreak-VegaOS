import {
  AccessToken,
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
    const next = this.queues.get(request.url)?.shift();
    return Promise.resolve(next ?? { kind: "failure", why: "other" });
  }

  to(url: string): RawRequest[] {
    return this.requests.filter((r) => r.url === url);
  }
}

const LIB_A = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const LIB_B = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const VIEWS_URL = "https://media.example/UserViews?includeHidden=true";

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

describe("libraries", () => {
  test("lists video libraries, leaves out music and playlists, and asks for hidden ones", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(
      VIEWS_URL,
      reply(
        200,
        JSON.stringify({
          Items: [
            { Id: LIB_A, Name: "Films", CollectionType: "movies" },
            { Id: LIB_B, Name: "Shows", CollectionType: "tvshows" },
            {
              Id: "cccccccccccccccccccccccccccccccc",
              Name: "Tunes",
              CollectionType: "music",
            },
            {
              Id: "dddddddddddddddddddddddddddddddd",
              Name: "Lists",
              CollectionType: "playlists",
            },
            { Id: "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee", Name: "Mix" },
            {
              Id: "{FFFFFFFF-ffff-ffff-ffff-ffffffffffff}",
              Name: "Clips",
              CollectionType: "musicvideos",
              Extra: 1,
            },
          ],
        }),
      ),
    );
    const result = await media.libraries(session);
    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    expect(result.value.map((l) => [l.id, l.name, l.kind])).toEqual([
      [LIB_A, "Films", "Movies"],
      [LIB_B, "Shows", "TvShows"],
      ["eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee", "Mix", "Mixed"],
      ["ffffffffffffffffffffffffffffffff", "Clips", "MusicVideos"],
    ]);
    expect(t.to(VIEWS_URL)[0].headers["Authorization"]).toContain(
      `Token="${SYNTHETIC_TOKEN}"`,
    );
  });

  test("names are cleaned: control and direction characters dropped, length capped, never empty", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(
      VIEWS_URL,
      reply(
        200,
        JSON.stringify({
          Items: [
            { Id: LIB_A, Name: "Fi\u202Elms\u0007", CollectionType: "movies" },
            { Id: LIB_B, Name: "x".repeat(500), CollectionType: "movies" },
            { Id: LIB_A, Name: "dup", CollectionType: "movies" },
            {
              Id: "99999999999999999999999999999999",
              Name: "a\ud800b\ue000",
              CollectionType: "movies",
            },
            {
              Id: "cccccccccccccccccccccccccccccccc",
              Name: "\u202E ",
              CollectionType: "movies",
            },
          ],
        }),
      ),
    );
    const result = await media.libraries(session);
    if (result.kind !== "ok") throw new Error("expected ok");
    expect(result.value[0].name).toBe("Films");
    expect(result.value[1].name.length).toBe(128);
    expect(result.value.find((l) => l.id.startsWith("cccc"))?.name).toBe(
      "Library",
    );
    expect(result.value.filter((l) => l.id === LIB_A).length).toBe(1);
    expect(result.value.find((l) => l.id.startsWith("9999"))?.name).toBe("ab");
  });

  test("a view with a bad ID, a wrong-typed field or a bad shape is NotJellyfin, and the text is not kept", async () => {
    const bodies = [
      { Items: [{ Id: "../etc", Name: "x", CollectionType: "movies" }] },
      { Items: [{ Id: LIB_A, Name: "x", CollectionType: 7 }] },
      { Items: [42] },
      { Items: {} },
      [],
    ];
    const failures: string[] = [];
    for (const body of bodies) {
      const t = new Scripted();
      const { media, session } = await signedIn(t);
      t.on(VIEWS_URL, reply(200, JSON.stringify(body)));
      const result = await media.libraries(session);
      if (kindOf(result) !== "NotJellyfin") failures.push(JSON.stringify(body));
      if (
        result.kind === "failure" &&
        JSON.stringify(result.error).includes("etc")
      )
        failures.push("kept text");
    }
    expect(failures).toEqual([]);
  });

  test("a 401 is SessionExpired and a redirect is Redirected", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(VIEWS_URL, reply(401));
    expect(kindOf(await media.libraries(session))).toBe("SessionExpired");
    const t2 = new Scripted();
    const second = await signedIn(t2);
    t2.on(VIEWS_URL, {
      kind: "response",
      status: 302,
      location: "https://other.example/",
      body: "",
    });
    expect(kindOf(await second.media.libraries(second.session))).toBe(
      "Redirected",
    );
  });
});

describe("existingLibraryIds", () => {
  const asked = (...ids: string[]) => new Set(ids.map((i) => itemId(i)));
  const itemsUrl = (ids: string[]) =>
    `https://media.example/Items?userId=user0001&ids=${encodeURIComponent(ids.join(","))}&limit=${ids.length}&enableTotalRecordCount=false&enableImages=false&enableUserData=false`;

  test("returns only the IDs that were asked about and came back", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(
      itemsUrl([LIB_A, LIB_B]),
      reply(
        200,
        JSON.stringify({
          Items: [{ Id: LIB_A }, { Id: "cccccccccccccccccccccccccccccccc" }],
        }),
      ),
    );
    const result = await media.existingLibraryIds(session, asked(LIB_A, LIB_B));
    if (result.kind !== "ok") throw new Error("expected ok");
    expect([...result.value].map((i) => i.value)).toEqual([LIB_A]);
  });

  test("two spellings of one ID are both reported when it exists", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(
      itemsUrl([LIB_A]),
      reply(200, JSON.stringify({ Items: [{ Id: LIB_A }] })),
    );
    const braced = `${LIB_A.slice(0, 8)}-${LIB_A.slice(8, 12)}-${LIB_A.slice(12, 16)}-${LIB_A.slice(16, 20)}-${LIB_A.slice(20)}`;
    const result = await media.existingLibraryIds(
      session,
      asked(LIB_A, braced),
    );
    if (result.kind !== "ok") throw new Error("expected ok");
    expect(result.value.size).toBe(2);
  });

  test("an empty set sends nothing, and a candidate that is not an ID is never sent", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    const before = t.requests.length;
    const empty = await media.existingLibraryIds(session, new Set());
    expect(kindOf(empty)).toBe("ok");
    const odd = await media.existingLibraryIds(session, asked("not-an-id"));
    expect(kindOf(odd)).toBe("ok");
    if (odd.kind === "ok") expect(odd.value.size).toBe(0);
    expect(t.requests.length).toBe(before);
  });

  test("more than 50 candidates are asked in more than one request, and a failure part-way is the result", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    const ids = Array.from({ length: 51 }, (_, i) =>
      i.toString(16).padStart(32, "0"),
    );
    t.on(
      itemsUrl(ids.slice(0, 50)),
      reply(200, JSON.stringify({ Items: [{ Id: ids[0] }] })),
    );
    t.on(itemsUrl(ids.slice(50)), reply(500));
    const result = await media.existingLibraryIds(session, asked(...ids));
    expect(kindOf(result)).not.toBe("ok");
    expect(t.requests.filter((r) => r.url.includes("/Items?")).length).toBe(2);
  });
});
