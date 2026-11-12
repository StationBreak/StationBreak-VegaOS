import {
  AccessToken,
  clientIdentity,
  itemId,
  mediaSource,
  mediaSourceId,
  ok,
  failure,
  playbackInfo,
  playSessionId,
  serverAddress,
  serverId,
  storedSession,
  userId,
  type MediaServerError,
  type Session,
} from "@stationbreak/core";
import {
  HlsUrls,
  JellyfinMediaServer,
  MAX_BODY_BYTES,
  type RawRequest,
  type RawResponse,
  type RawTransport,
} from "@stationbreak/jellyfin";
import { createAppTransport, createMediaServer } from "../session/client";
import { runFeeder } from "./player/hlsFeeder";
import { ServerPlaybackSource, type ServerMedia } from "./serverPlayback";

const ITEM = "0123456789abcdef0123456789abcdef";
const SERVER_ID = "fedcba9876543210fedcba9876543210";
const TOKEN = "synthetic-token-0001";
const ADDRESS = serverAddress("Https", "media.example", 443);
const ORIGIN = "https://media.example";

const BINARY = new Uint8Array([0xff, 0xfe, 0x00, 0x80, 0xc3, 0x28]);

function sessionOf(): Session {
  return {
    userId: userId("user0001"),
    token: new AccessToken(TOKEN),
    server: { id: serverId(SERVER_ID), name: "Synthetic", version: "12.0.0" },
    address: ADDRESS,
    acknowledgement: null,
    isAdministrator: false,
  } as unknown as Session;
}

const SOURCE = mediaSource(
  mediaSourceId("src00001"),
  null,
  "mkv",
  null,
  false,
  false,
  true,
);

function stubMedia(over: Partial<ServerMedia> = {}): {
  media: ServerMedia;
  stopped: string[];
  asked: string[];
  urls: string[];
} {
  const stopped: string[] = [];
  const asked: string[] = [];
  const urls: string[] = [];
  let n = 0;
  const media: ServerMedia = {
    playbackInfo: (_session, item) => {
      asked.push(item.value);
      return Promise.resolve(
        ok(
          playbackInfo(
            item,
            playSessionId(`play-${++n}`),
            [SOURCE],
            new HlsUrls(ADDRESS, item, null),
          ),
        ),
      );
    },
    stopEncoding: (_session, play) => {
      stopped.push(play.value);
      return Promise.resolve(ok(undefined));
    },
    authorizedBytes: (_session, url) => {
      urls.push(url);
      return Promise.resolve(ok(BINARY));
    },
    ...over,
  };
  return { media, stopped, asked, urls };
}

function query(url: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const pair of url.split("?")[1].split("&")) {
    const [k, v] = pair.split("=");
    out.set(decodeURIComponent(k), decodeURIComponent(v));
  }
  return out;
}

describe("ServerPlaybackSource.describe", () => {
  it("asks for the item and points the feeder at its master playlist on the session's origin, with no header", async () => {
    const { media, asked } = stubMedia();
    const source = new ServerPlaybackSource(media, () => sessionOf(), {
      videoOnly: false,
    });
    const target = await source.describe(ITEM, 61_000);

    expect(asked).toEqual([ITEM]);
    expect(target.kind).toBe("hlsMse");
    if (target.kind !== "hlsMse") return;
    expect(
      target.playlistUrl.startsWith(`${ORIGIN}/Videos/${ITEM}/master.m3u8?`),
    ).toBe(true);
    expect(target.headers).toEqual({});
    expect(target.playlistUrl).not.toContain(TOKEN);
    expect(target.startOffsetMs).toBe(61_000);
    expect(target.videoOnly).toBe(false);
    expect(target.sourceBufferType).toContain("mp4a");
    const q = query(target.playlistUrl);
    expect(q.get("SegmentContainer")).toBe("mp4");
    expect(q.get("AudioCodec")).toBe("aac");
    expect(q.get("PlaySessionId")).toBe("play-1");
    expect(q.has("StartTimeTicks")).toBe(false);
  });

  it("video only leaves the audio out of the request and the buffer type", async () => {
    const { media } = stubMedia();
    const source = new ServerPlaybackSource(media, () => sessionOf(), {
      videoOnly: true,
    });
    const target = await source.describe(ITEM, -5);
    if (target.kind !== "hlsMse") throw new Error("setup");
    expect(target.videoOnly).toBe(true);
    expect(target.startOffsetMs).toBe(0);
    expect(target.sourceBufferType).not.toContain("mp4a");
    const q = query(target.playlistUrl);
    expect(q.has("AudioCodec")).toBe(false);
    expect(q.has("AudioBitrate")).toBe(false);
    expect(q.get("SegmentContainer")).toBe("mp4");
  });

  it("says nothing to play with no session, no item id, a refused request or no source", async () => {
    const { media } = stubMedia();
    const options = { videoOnly: false };
    expect(
      await new ServerPlaybackSource(media, () => null, options).describe(
        ITEM,
        0,
      ),
    ).toEqual({ kind: "none", reason: "noSession" });
    expect(
      await new ServerPlaybackSource(
        media,
        () => sessionOf(),
        options,
      ).describe("", 0),
    ).toEqual({ kind: "none", reason: "noStream" });
    const refused: MediaServerError = { kind: "ServerError", causes: [] };
    const fails = stubMedia({
      playbackInfo: () => Promise.resolve(failure(refused)),
    }).media;
    expect(
      await new ServerPlaybackSource(
        fails,
        () => sessionOf(),
        options,
      ).describe(ITEM, 0),
    ).toEqual({ kind: "none", reason: "noStream" });
    const empty = stubMedia({
      playbackInfo: (_s, item) =>
        Promise.resolve(
          ok(
            playbackInfo(
              item,
              null,
              [],
              new HlsUrls(ADDRESS, itemId(ITEM), null),
            ),
          ),
        ),
    }).media;
    expect(
      await new ServerPlaybackSource(
        empty,
        () => sessionOf(),
        options,
      ).describe(ITEM, 0),
    ).toEqual({ kind: "none", reason: "noStream" });
  });
});

describe("ServerPlaybackSource transcodes", () => {
  it("stops the last stream's transcode when the next is asked for, and on release, once each", async () => {
    const { media, stopped } = stubMedia();
    const source = new ServerPlaybackSource(media, () => sessionOf(), {
      videoOnly: false,
    });
    await source.describe(ITEM, 0);
    expect(stopped).toEqual([]);
    await source.describe(ITEM, 0);
    expect(stopped).toEqual(["play-1"]);
    source.release();
    source.release();
    expect(stopped).toEqual(["play-1", "play-2"]);
  });

  it("a stop that fails or throws is ignored", async () => {
    const { media } = stubMedia({
      stopEncoding: () => Promise.reject(new Error("boom")),
    });
    const source = new ServerPlaybackSource(media, () => sessionOf(), {
      videoOnly: false,
    });
    await source.describe(ITEM, 0);
    expect(() => source.release()).not.toThrow();
    await Promise.resolve();
  });
});

async function fetcherOf(media: ServerMedia, session: () => Session | null) {
  const source = new ServerPlaybackSource(media, session, {
    videoOnly: false,
  });
  const target = await source.describe(ITEM, 0);
  if (target.kind !== "hlsMse" || target.fetch === undefined) {
    throw new Error("setup");
  }
  return target.fetch;
}

describe("the feeder's fetch", () => {
  it("hands a segment on as the bytes it got, and refuses to read it as text", async () => {
    const { media } = stubMedia();
    const fetchIt = await fetcherOf(media, () => sessionOf());
    const response = await fetchIt(`${ORIGIN}/Videos/${ITEM}/hls1/0.mp4`, {
      headers: {},
    });
    expect(response.ok).toBe(true);
    expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual(
      Array.from(BINARY),
    );
    await expect(response.text()).rejects.toThrow();
  });

  it("reads a playlist as text, under the small cap; a segment gets the client's own", async () => {
    const caps: (number | undefined)[] = [];
    const text = new TextEncoder().encode("#EXTM3U\n");
    const { media } = stubMedia({
      authorizedBytes: (_s, _u, max) => {
        caps.push(max);
        return Promise.resolve(ok(text));
      },
    });
    const fetchIt = await fetcherOf(media, () => sessionOf());
    const playlist = await fetchIt(`${ORIGIN}/Videos/x/main.m3u8?a=1`, {
      headers: {},
    });
    expect(await playlist.text()).toBe("#EXTM3U\n");
    await fetchIt(`${ORIGIN}/Videos/x/hls1/0.mp4?a=1`, { headers: {} });
    expect(caps).toEqual([MAX_BODY_BYTES, undefined]);
  });

  it("reports a 404 and a 401 by status, and every other failure as a throw with no detail", async () => {
    const answer = (kind: MediaServerError["kind"]) =>
      stubMedia({
        authorizedBytes: () =>
          Promise.resolve(failure({ kind, causes: [] } as MediaServerError)),
      }).media;
    const notFound = await fetcherOf(answer("NotFound"), () => sessionOf());
    expect(await notFound(`${ORIGIN}/a`, { headers: {} })).toMatchObject({
      ok: false,
      status: 404,
    });
    const expired = await fetcherOf(answer("SessionExpired"), () =>
      sessionOf(),
    );
    expect(await expired(`${ORIGIN}/a`, { headers: {} })).toMatchObject({
      ok: false,
      status: 401,
    });
    const redirected = await fetcherOf(answer("Redirected"), () => sessionOf());
    await expect(
      redirected(`${ORIGIN}/a`, { headers: {} }),
    ).rejects.toMatchObject({ message: "No answer." });
  });

  it("sends nothing after the session is gone", async () => {
    const { media, urls } = stubMedia();
    let held: Session | null = sessionOf();
    const fetchIt = await fetcherOf(media, () => held);
    held = null;
    await expect(fetchIt(`${ORIGIN}/a`, { headers: {} })).rejects.toThrow();
    expect(urls).toEqual([]);
  });
});

// The whole path with the real Jellyfin client under it: the playlist, the init segment and the segments are fetched
// through `authorizedBytes`, which is the one place the token is added.
describe("with the real client", () => {
  const INFO = JSON.stringify({
    ServerName: "Synthetic",
    Version: "12.0.0",
    Id: SERVER_ID,
    ProductName: "Jellyfin Server",
    StartupWizardCompleted: true,
  });
  const MASTER =
    "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=900000\nmain.m3u8?MediaSourceId=src00001\n";
  const MEDIA =
    '#EXTM3U\n#EXT-X-MAP:URI="hls1/main/-1.mp4"\n#EXTINF:6.0,\nhls1/main/0.mp4?x=1\n#EXTINF:6.0,\nhls1/main/1.mp4?x=1\n#EXT-X-ENDLIST\n';

  class Serving implements RawTransport {
    readonly redirectsStripAuthorizationAndAreReported = true;
    readonly seen: RawRequest[] = [];
    evilSegment = false;
    send(request: RawRequest): Promise<RawResponse> {
      this.seen.push(request);
      const path = request.url.slice(ORIGIN.length).split("?")[0];
      const reply = (text: string): Promise<RawResponse> =>
        Promise.resolve({
          kind: "response",
          status: 200,
          location: null,
          body: text,
        });
      if (path === "/System/Info/Public") return reply(INFO);
      if (path === "/Users/Me") {
        return reply(
          JSON.stringify({
            Id: "user0001",
            Policy: { IsAdministrator: false },
          }),
        );
      }
      if (path.endsWith("master.m3u8")) {
        return request.as === "bytes"
          ? Promise.resolve({
              kind: "response",
              status: 200,
              location: null,
              body: "",
              bytes: new TextEncoder().encode(MASTER),
            })
          : reply(MASTER);
      }
      const bytes = path.endsWith("main.m3u8")
        ? new TextEncoder().encode(
            this.evilSegment
              ? MEDIA.replace("hls1/main/1.mp4", "https://evil.example/1.mp4")
              : MEDIA,
          )
        : new Uint8Array([
            path.endsWith("-1.mp4") ? 9 : path.endsWith("/0.mp4") ? 1 : 2,
          ]);
      return Promise.resolve({
        kind: "response",
        status: 200,
        location: null,
        body: "",
        bytes,
      });
    }
  }

  async function setup(transport: RawTransport) {
    const server = new JellyfinMediaServer(
      transport,
      { deviceId: () => Promise.resolve("synthetic-device") },
      clientIdentity("StationBreak", "Synthetic TV", "0.0.1"),
      { timeoutMs: 1000 },
    );
    const resumed = await server.resume(
      storedSession(
        userId("user0001"),
        new AccessToken(TOKEN),
        serverId(SERVER_ID),
        ADDRESS,
        null,
      ),
    );
    if (resumed.kind !== "ok") throw new Error("setup");
    const session = resumed.value;
    const media: ServerMedia = {
      ...stubMedia().media,
      authorizedBytes: (s, u, m) => server.authorizedBytes(s, u, m),
    };
    return new ServerPlaybackSource(media, () => session, {
      videoOnly: false,
    });
  }

  async function feed(source: ServerPlaybackSource) {
    const target = await source.describe(ITEM, 6_500);
    if (target.kind !== "hlsMse" || target.fetch === undefined) {
      throw new Error("setup");
    }
    const appended: number[][] = [];
    const outcome = await runFeeder({
      fetch: target.fetch,
      sink: {
        append: (data) => {
          appended.push(Array.from(new Uint8Array(data)));
          return Promise.resolve();
        },
        endOfStream: () => undefined,
      },
      playlistUrl: target.playlistUrl,
      headers: target.headers,
      startOffsetMs: target.startOffsetMs,
      isCancelled: () => false,
      bufferedAheadMs: () => 0,
      sleep: () => Promise.resolve(),
    });
    return { outcome, appended };
  }

  it("plays the init segment, then from the segment holding the offset, every request carrying the token only in its header", async () => {
    const transport = new Serving();
    const { outcome, appended } = await feed(await setup(transport));

    expect(outcome).toBe("ended");
    // Offset 6.5 s is in the second 6 s segment: init, then segment 1 only.
    expect(appended).toEqual([[9], [2]]);
    const forServer = transport.seen.filter(
      (r) => !r.url.endsWith("/System/Info/Public"),
    );
    expect(forServer.length).toBeGreaterThan(0);
    for (const request of forServer) {
      expect(request.url.startsWith(`${ORIGIN}/`)).toBe(true);
      expect(request.url).not.toContain(TOKEN);
      expect(request.headers.Authorization).toContain(TOKEN);
    }
  });

  it("a segment on another origin is never requested, and the feed fails with fixed text", async () => {
    const transport = new Serving();
    transport.evilSegment = true;
    await expect(feed(await setup(transport))).rejects.toMatchObject({
      name: "FeederError",
      kind: "format",
    });
    expect(transport.seen.some((r) => r.url.includes("evil.example"))).toBe(
      false,
    );
  });
});

describe("a release build", () => {
  it("cannot fetch a segment: the client refuses the token call before anything is sent", async () => {
    const calls: string[] = [];
    const fetchSpy = ((url: string) => {
      calls.push(url);
      return Promise.reject(new Error("must not be called"));
    }) as unknown as typeof fetch;
    const server = createMediaServer(
      createAppTransport(fetchSpy, false),
      undefined,
      false,
    );
    const source = new ServerPlaybackSource(
      {
        ...stubMedia().media,
        authorizedBytes: (s, u, m) => server.authorizedBytes(s, u, m),
      },
      () => sessionOf(),
      { videoOnly: false },
    );
    const target = await source.describe(ITEM, 0);
    if (target.kind !== "hlsMse" || target.fetch === undefined) {
      throw new Error("setup");
    }
    await expect(
      target.fetch(target.playlistUrl, { headers: {} }),
    ).rejects.toMatchObject({ message: "No answer." });
    expect(calls).toEqual([]);
  });
});
