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

const ITEM = "0123456789abcdef0123456789abcdef";
const BASE = "https://media.example/";
const NOT_JELLYFIN = {
  kind: "failure",
  error: { kind: "NotJellyfin", causes: [] },
};

describe("itemDetails", () => {
  test("asks for the overview and genres as the signed-in user, and returns sanitized text", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(
      `${BASE}Items/${ITEM}`,
      reply(
        200,
        JSON.stringify({
          Overview: "<p>One</p><p>Two</p>\u202e&lt;b&gt;",
          ProductionYear: 1999,
          Genres: ["Sci</p>Fi", "", "Drama", "<b>Bold</b>"],
          RunTimeTicks: 36_000_000_000,
        }),
      ),
    );
    const r = await media.itemDetails(session, itemId(ITEM));
    expect(r).toEqual({
      kind: "ok",
      value: {
        overview: "One\nTwo\n<b>",
        productionYear: 1999,
        genres: ["Sci Fi", "Drama", "Bold"],
        runtime: 3_600_000n,
        officialRating: null,
        criticRating: null,
        communityRating: null,
        media: null,
        logo: null,
      },
    });
    const sent = new URL(t.requests.at(-1)?.url ?? BASE);
    expect(sent.pathname).toBe(`/Items/${ITEM}`);
    expect(sent.searchParams.get("userId")).toBe("user0001");
    expect(sent.searchParams.get("fields")).toBe(
      "Overview,Genres,MediaSources",
    );
    expect(t.requests.at(-1)?.method).toBe("GET");
  });

  test("absent and null fields are the empty details", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(
      `${BASE}Items/${ITEM}`,
      reply(200, "{}"),
      reply(
        200,
        JSON.stringify({
          Overview: null,
          ProductionYear: null,
          Genres: null,
          RunTimeTicks: null,
        }),
      ),
    );
    const empty = {
      kind: "ok",
      value: {
        overview: null,
        productionYear: null,
        genres: [],
        runtime: null,
        officialRating: null,
        criticRating: null,
        communityRating: null,
        media: null,
        logo: null,
      },
    };
    expect(await media.itemDetails(session, itemId(ITEM))).toEqual(empty);
    expect(await media.itemDetails(session, itemId(ITEM))).toEqual(empty);
  });

  test("the rating, the two scores and the first source's tracks, for the panel's tags", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(
      `${BASE}Items/${ITEM}`,
      reply(
        200,
        JSON.stringify({
          OfficialRating: "TV-MA",
          CriticRating: 67.5,
          CommunityRating: 7.84,
          MediaSources: [
            {
              MediaStreams: [
                { Type: "Subtitle" },
                { Type: "Video", Width: 1920, Height: 800 },
                { Type: "Audio", Channels: 2 },
                { Type: "Audio", Channels: 6, IsDefault: true },
              ],
            },
            { MediaStreams: [{ Type: "Video", Width: 640, Height: 480 }] },
          ],
        }),
      ),
    );
    const r = await media.itemDetails(session, itemId(ITEM));
    if (r.kind !== "ok") throw new Error("expected ok");
    expect(r.value).toMatchObject({
      officialRating: "TV-MA",
      criticRating: 68,
      communityRating: 7.84,
      media: {
        videoWidth: 1920,
        videoHeight: 800,
        audioChannels: 6,
        hasSubtitles: true,
      },
    });
  });

  test("with no default the first audio is taken; no subtitle track is none; no tracks is no summary", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(
      `${BASE}Items/${ITEM}`,
      reply(
        200,
        '{"MediaSources":[{"MediaStreams":[{"Type":"audio","Channels":8},{"Type":"Audio","Channels":2}]}]}',
      ),
      reply(200, '{"MediaSources":[{}]}'),
      reply(200, '{"MediaSources":[]}'),
    );
    const first = await media.itemDetails(session, itemId(ITEM));
    if (first.kind !== "ok") throw new Error("expected ok");
    expect(first.value.media).toEqual({
      videoWidth: null,
      videoHeight: null,
      audioChannels: 8,
      hasSubtitles: false,
    });
    for (let i = 0; i < 2; i++) {
      const r = await media.itemDetails(session, itemId(ITEM));
      if (r.kind !== "ok") throw new Error("expected ok");
      expect(r.value.media).toBeNull();
    }
  });

  test("an odd rating, score or track number drops that detail and never the whole answer", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(
      `${BASE}Items/${ITEM}`,
      reply(
        200,
        JSON.stringify({
          Overview: "Kept",
          OfficialRating: "ABCDEFGHIJKLMNOPQRSTUV",
          CriticRating: 140,
          CommunityRating: "high",
          MediaSources: [
            {
              MediaStreams: [
                { Type: "Video", Width: "wide", Height: -1 },
                { Type: "Audio", Channels: 2.5 },
              ],
            },
          ],
        }),
      ),
      reply(
        200,
        JSON.stringify({
          OfficialRating: 5,
          CriticRating: -1,
          CommunityRating: 11,
        }),
      ),
    );
    const r = await media.itemDetails(session, itemId(ITEM));
    if (r.kind !== "ok") throw new Error("expected ok");
    expect(r.value).toMatchObject({
      overview: "Kept",
      officialRating: null,
      criticRating: null,
      communityRating: null,
      media: {
        videoWidth: null,
        videoHeight: null,
        audioChannels: null,
        hasSubtitles: false,
      },
    });
    const second = await media.itemDetails(session, itemId(ITEM));
    if (second.kind !== "ok") throw new Error("expected ok");
    expect(second.value).toMatchObject({
      officialRating: null,
      criticRating: null,
      communityRating: null,
    });
  });

  test("a runtime that is not positive or is past 2^53 ticks is none", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(
      `${BASE}Items/${ITEM}`,
      reply(200, '{"RunTimeTicks":0}'),
      reply(200, '{"RunTimeTicks":-4}'),
      reply(200, '{"RunTimeTicks":1e30}'),
    );
    for (let i = 0; i < 3; i++) {
      const r = await media.itemDetails(session, itemId(ITEM));
      if (r.kind !== "ok") throw new Error("expected ok");
      expect(r.value.runtime).toBeNull();
    }
  });

  test.each([
    ["not JSON", "{"],
    ["an array", "[]"],
    ["a numeric Overview", '{"Overview":5}'],
    ["a string year", '{"ProductionYear":"1999"}'],
    ["a fractional year", '{"ProductionYear":1999.5}'],
    ["an out-of-range year", '{"ProductionYear":3000000000}'],
    ["Genres that is not an array", '{"Genres":"Drama"}'],
    ["a non-string genre", '{"Genres":["Drama",5]}'],
    ["a null genre", '{"Genres":[null]}'],
    ["string ticks", '{"RunTimeTicks":"5"}'],
    ["fractional ticks", '{"RunTimeTicks":1.5}'],
  ])("%s fails as NotJellyfin", async (_name, text) => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(`${BASE}Items/${ITEM}`, reply(200, text));
    expect(await media.itemDetails(session, itemId(ITEM))).toEqual(
      NOT_JELLYFIN,
    );
  });

  test("other fields cannot fail the answer", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(
      `${BASE}Items/${ITEM}`,
      reply(200, '{"Name":5,"Studios":"x","MediaSources":3,"Overview":"ok"}'),
    );
    const r = await media.itemDetails(session, itemId(ITEM));
    if (r.kind !== "ok") throw new Error("expected ok");
    expect(r.value.overview).toBe("ok");
  });

  test("an overview of hostile text and length is bounded", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(
      `${BASE}Items/${ITEM}`,
      reply(200, JSON.stringify({ Overview: "<".repeat(900_000) })),
    );
    const r = await media.itemDetails(session, itemId(ITEM));
    expect(r.kind).toBe("ok");
  });

  test("failures pass through, and an item that is not an id is refused before any request", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(`${BASE}Items/${ITEM}`, reply(404));
    expect(kindOf(await media.itemDetails(session, itemId(ITEM)))).toBe(
      "NotFound",
    );
    const before = t.requests.length;
    await expect(
      media.itemDetails(session, itemId("not-an-id")),
    ).rejects.toThrow(RangeError);
    expect(t.requests.length).toBe(before);
  });
});

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const OWNER = "fedcba9876543210fedcba9876543210";

function bytesReply(bytes: Uint8Array, status = 200): RawResponse {
  return { kind: "response", status, location: null, body: "", bytes };
}

describe("the logo of an item's details", () => {
  const details = async (body: unknown) => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(`${BASE}Items/${ITEM}`, reply(200, JSON.stringify(body)));
    const r = await media.itemDetails(session, itemId(ITEM));
    if (r.kind !== "ok") throw new Error("expected ok");
    return r.value.logo;
  };

  test("is the item's own, else its nearest parent's", async () => {
    expect(await details({ ImageTags: { Logo: "tag-1_A" } })).toEqual({
      owner: itemId(ITEM),
      tag: "tag-1_A",
    });
    expect(
      await details({
        ImageTags: { Primary: "p" },
        ParentLogoItemId: OWNER,
        ParentLogoImageTag: "parent9",
      }),
    ).toEqual({ owner: itemId(OWNER), tag: "parent9" });
    // The own logo wins over the parent's.
    expect(
      await details({
        ImageTags: { Logo: "own" },
        ParentLogoItemId: OWNER,
        ParentLogoImageTag: "parent9",
      }),
    ).toEqual({ owner: itemId(ITEM), tag: "own" });
  });

  test("is none for no logo, an unsafe or oversize tag, or an odd shape", async () => {
    expect(await details({})).toBeNull();
    expect(await details({ ImageTags: { Logo: "a b" } })).toBeNull();
    expect(await details({ ImageTags: { Logo: "a?x=1" } })).toBeNull();
    expect(await details({ ImageTags: { Logo: "" } })).toBeNull();
    expect(await details({ ImageTags: { Logo: "a".repeat(65) } })).toBeNull();
    expect(await details({ ImageTags: { Logo: 7 } })).toBeNull();
    expect(await details({ ImageTags: [] })).toBeNull();
    expect(
      await details({ ParentLogoItemId: "", ParentLogoImageTag: "t" }),
    ).toBeNull();
    expect(await details({ ParentLogoItemId: OWNER })).toBeNull();
  });
});

describe("logo", () => {
  test("asks for the image of its owner by tag and height, with the token only in the header", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(`${BASE}Items/${OWNER}/Images/Logo`, bytesReply(PNG));
    const r = await media.logo(
      session,
      { owner: itemId(OWNER), tag: "t_1" },
      192,
    );
    expect(r).toEqual({ kind: "ok", value: PNG });
    const sent = t.requests.at(-1);
    const url = new URL(sent?.url ?? BASE);
    expect(url.pathname).toBe(`/Items/${OWNER}/Images/Logo`);
    expect(url.searchParams.get("tag")).toBe("t_1");
    expect(url.searchParams.get("maxHeight")).toBe("192");
    expect(sent?.url).not.toContain(SYNTHETIC_TOKEN);
    expect(sent?.headers.Authorization).toContain(SYNTHETIC_TOKEN);
    expect(sent?.as).toBe("bytes");
    expect(sent?.maxBodyBytes).toBe(1 << 20);
  });

  test("holds the height to 1 to 1024", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(`${BASE}Items/${OWNER}/Images/Logo`, bytesReply(PNG), bytesReply(PNG));
    const logo = { owner: itemId(OWNER), tag: "t" };
    await media.logo(session, logo, 5000);
    expect(
      new URL(t.requests.at(-1)?.url ?? BASE).searchParams.get("maxHeight"),
    ).toBe("1024");
    await media.logo(session, logo, 0);
    expect(
      new URL(t.requests.at(-1)?.url ?? BASE).searchParams.get("maxHeight"),
    ).toBe("1");
  });

  test("answers only an image, and nothing for an unsafe tag or owner (no request made)", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(
      `${BASE}Items/${OWNER}/Images/Logo`,
      bytesReply(new TextEncoder().encode("<html>not an image</html>")),
    );
    const owner = itemId(OWNER);
    expect(kindOf(await media.logo(session, { owner, tag: "t" }, 192))).toBe(
      "NotJellyfin",
    );
    const before = t.requests.length;
    expect(
      kindOf(await media.logo(session, { owner, tag: "a&b=1" }, 192)),
    ).toBe("NotJellyfin");
    expect(
      kindOf(await media.logo(session, { owner: itemId("zz"), tag: "t" }, 192)),
    ).toBe("NotJellyfin");
    expect(t.requests.length).toBe(before);
  });

  test("a refusal passes through", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(
      `${BASE}Items/${OWNER}/Images/Logo`,
      bytesReply(new Uint8Array(0), 404),
    );
    expect(
      kindOf(
        await media.logo(session, { owner: itemId(OWNER), tag: "t" }, 192),
      ),
    ).toBe("NotFound");
  });
});
