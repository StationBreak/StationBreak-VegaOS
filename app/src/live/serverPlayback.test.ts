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
  TOO_LARGE_CAUSE,
  type RawRequest,
  type RawResponse,
  type RawTransport,
} from "@stationbreak/jellyfin";
import { createAppTransport, createMediaServer } from "../session/client";
import { runFeeder } from "./player/hlsFeeder";
import {
  MAX_INIT_SEGMENT_BYTES,
  MAX_PLAYLIST_BYTES,
  ServerPlaybackSource,
  type ServerMedia,
  type ServerPlaybackOptions,
} from "./serverPlayback";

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

// One session object, as the holder keeps one: the source compares sessions by identity.
const SESSION = sessionOf();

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

function u32(n: number): number[] {
  return [
    Math.floor(n / 16_777_216) % 256,
    Math.floor(n / 65_536) % 256,
    Math.floor(n / 256) % 256,
    n % 256,
  ];
}
function box(type: string, ...parts: number[][]): number[] {
  const body = parts.flat();
  return [
    ...u32(8 + body.length),
    ...Array.from(type, (c) => c.charCodeAt(0)),
    ...body,
  ];
}
/** A synthetic init segment: High 4.1 video, and an AAC track when `withAudio`. */
function initSegment(withAudio: boolean): ArrayBuffer {
  const zeros = (n: number) => new Array<number>(n).fill(0);
  const track = (entry: number[]) =>
    box(
      "trak",
      box(
        "mdia",
        box("minf", box("stbl", box("stsd", zeros(4), u32(1), entry))),
      ),
    );
  const video = box(
    "avc1",
    zeros(78),
    box("avcC", [1, 0x64, 0x00, 0x29, 0xff, 0xe1, 0, 0]),
  );
  const audio = box("mp4a", zeros(28), box("esds", zeros(12)));
  return new Uint8Array(
    box("moov", track(video), ...(withAudio ? [track(audio)] : [])),
  ).buffer;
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
    const source = new ServerPlaybackSource(media, () => SESSION);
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
    const q = query(target.playlistUrl);
    expect(q.get("SegmentContainer")).toBe("mp4");
    expect(q.get("AudioCodec")).toBe("aac");
    expect(q.get("PlaySessionId")).toBe("play-1");
    expect(q.has("StartTimeTicks")).toBe(false);
  });

  it("opens the buffer for the tracks the init segment really has, not for a guess", async () => {
    const { media } = stubMedia();
    const target = await new ServerPlaybackSource(
      media,
      () => SESSION,
    ).describe(ITEM, -5);
    if (target.kind !== "hlsMse") throw new Error("setup");
    expect(target.startOffsetMs).toBe(0);
    const choose = target.sourceBufferType;
    if (typeof choose !== "function") throw new Error("not chosen from init");
    expect(choose(initSegment(false))).toEqual({
      type: 'video/mp4; codecs="avc1.640029"',
      hasAudio: false,
    });
    expect(choose(initSegment(true))).toEqual({
      type: 'video/mp4; codecs="avc1.640029,mp4a.40.2"',
      hasAudio: true,
    });
    expect(() => choose(new ArrayBuffer(3))).toThrow();
  });

  it("asks for audio like any stream: no request variant drops it", async () => {
    const { media } = stubMedia();
    const target = await new ServerPlaybackSource(
      media,
      () => SESSION,
    ).describe(ITEM, 0);
    if (target.kind !== "hlsMse") throw new Error("setup");
    const q = query(target.playlistUrl);
    expect(q.get("AudioCodec")).toBe("aac");
    expect(q.has("AudioBitrate")).toBe(true);
    expect(q.get("SegmentContainer")).toBe("mp4");
  });

  it("says nothing to play with no session, no item id, a refused request or no source", async () => {
    const { media } = stubMedia();
    expect(
      await new ServerPlaybackSource(media, () => null).describe(ITEM, 0),
    ).toEqual({ kind: "none", reason: "noSession" });
    expect(
      await new ServerPlaybackSource(media, () => SESSION).describe("", 0),
    ).toEqual({ kind: "none", reason: "noStream" });
    const refused: MediaServerError = { kind: "ServerError", causes: [] };
    const fails = stubMedia({
      playbackInfo: () => Promise.resolve(failure(refused)),
    }).media;
    expect(
      await new ServerPlaybackSource(fails, () => SESSION).describe(ITEM, 0),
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
      await new ServerPlaybackSource(empty, () => SESSION).describe(ITEM, 0),
    ).toEqual({ kind: "none", reason: "noStream" });
  });
});

describe("ServerPlaybackSource transcodes", () => {
  it("stops the last stream's transcode when the next is asked for, and on release, once each", async () => {
    const { media, stopped } = stubMedia();
    const source = new ServerPlaybackSource(media, () => SESSION);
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
    const source = new ServerPlaybackSource(media, () => SESSION);
    await source.describe(ITEM, 0);
    expect(() => source.release()).not.toThrow();
    await Promise.resolve();
  });
});

describe("a session that is no longer the signed-in one", () => {
  it("is not fetched with, and its transcode is not asked to stop", async () => {
    const { media, stopped, urls } = stubMedia();
    const first = sessionOf();
    let held: Session | null = first;
    const source = new ServerPlaybackSource(media, () => held);
    const target = await source.describe(ITEM, 0);
    if (target.kind !== "hlsMse") throw new Error("setup");

    // A different sign-in (the same account, a new session object) takes the place of the first.
    held = sessionOf();
    await expect(
      target.fetch(`${ORIGIN}/Videos/${ITEM}/main.m3u8`, { headers: {} }),
    ).rejects.toThrow();
    expect(urls).toEqual([]);

    source.release();
    expect(stopped).toEqual([]);
  });

  it("is not stopped after a sign-out either", async () => {
    const { media, stopped } = stubMedia();
    let held: Session | null = sessionOf();
    const source = new ServerPlaybackSource(media, () => held);
    await source.describe(ITEM, 0);
    held = null;
    source.release();
    expect(stopped).toEqual([]);
  });

  it("an answer to the stream request that arrives after a sign-out gives nothing to play", async () => {
    let held: Session | null = sessionOf();
    const { media } = stubMedia({
      playbackInfo: (_s, item) => {
        held = null;
        return Promise.resolve(
          ok(
            playbackInfo(
              item,
              playSessionId("play-9"),
              [SOURCE],
              new HlsUrls(ADDRESS, item, null),
            ),
          ),
        );
      },
    });
    expect(
      await new ServerPlaybackSource(media, () => held).describe(ITEM, 0),
    ).toEqual({ kind: "none", reason: "noSession" });
  });
});

describe("an expired session", () => {
  const expiredAnswer = (): ServerMedia =>
    stubMedia({
      authorizedBytes: () =>
        Promise.resolve(
          failure({ kind: "SessionExpired", causes: [] } as MediaServerError),
        ),
    }).media;

  it("seen while fetching signs out, once, however many fetches follow", async () => {
    let signedOut = 0;
    const fetchIt = await fetcherOf(expiredAnswer(), () => SESSION, {
      onSessionExpired: () => signedOut++,
    });
    await fetchIt(`${ORIGIN}/a`, { headers: {} });
    await fetchIt(`${ORIGIN}/b`, { headers: {} });
    expect(signedOut).toBe(1);
  });

  it("seen while asking for the stream signs out and gives nothing to play", async () => {
    let signedOut = 0;
    const { media } = stubMedia({
      playbackInfo: () =>
        Promise.resolve(
          failure({ kind: "SessionExpired", causes: [] } as MediaServerError),
        ),
    });
    const target = await new ServerPlaybackSource(media, () => SESSION, {
      onSessionExpired: () => signedOut++,
    }).describe(ITEM, 0);
    expect(target).toEqual({ kind: "none", reason: "noStream" });
    expect(signedOut).toBe(1);
  });

  it("a sign-out that throws changes nothing", async () => {
    const fetchIt = await fetcherOf(expiredAnswer(), () => SESSION, {
      onSessionExpired: () => {
        throw new Error("boom");
      },
    });
    await expect(
      fetchIt(`${ORIGIN}/a`, { headers: {} }),
    ).resolves.toMatchObject({ status: 401 });
  });
});

async function fetcherOf(
  media: ServerMedia,
  session: () => Session | null,
  options: ServerPlaybackOptions = {},
) {
  const source = new ServerPlaybackSource(media, session, options);
  const target = await source.describe(ITEM, 0);
  if (target.kind !== "hlsMse") {
    throw new Error("setup");
  }
  return target.fetch;
}

describe("the feeder's fetch", () => {
  it("hands a segment on as the bytes it got, and refuses to read it as text", async () => {
    const { media } = stubMedia();
    const fetchIt = await fetcherOf(media, () => SESSION);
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
      authorizedBytes: (_s, _u, o) => {
        caps.push(o.maxBytes);
        return Promise.resolve(ok(text));
      },
    });
    const fetchIt = await fetcherOf(media, () => SESSION);
    const playlist = await fetchIt(`${ORIGIN}/Videos/x/main.m3u8?a=1`, {
      headers: {},
    });
    expect(await playlist.text()).toBe("#EXTM3U\n");
    await fetchIt(`${ORIGIN}/Videos/x/hls1/0.mp4?a=1`, { headers: {} });
    expect(caps).toEqual([MAX_PLAYLIST_BYTES, undefined]);
    // Jellyfin's media playlist for an 84-minute film measured 1,404,322 bytes, over the 1 MiB JSON cap.
    expect(MAX_PLAYLIST_BYTES).toBeGreaterThan(1_404_322);
    expect(MAX_PLAYLIST_BYTES).toBeGreaterThan(MAX_BODY_BYTES);
    // An upper bound too: the cap is not raised further by accident (crew:security review of #96).
    expect(MAX_PLAYLIST_BYTES).toBe(8 * 1024 * 1024);
  });

  it("caps the init segment small: the feeder says which request it is", async () => {
    const caps: (number | undefined)[] = [];
    const { media } = stubMedia({
      authorizedBytes: (_s, _u, o) => {
        caps.push(o.maxBytes);
        return Promise.resolve(ok(BINARY));
      },
    });
    const fetchIt = await fetcherOf(media, () => SESSION);
    await fetchIt(`${ORIGIN}/Videos/x/hls1/main/-1.mp4`, {
      headers: {},
      initSegment: true,
    });
    expect(caps).toEqual([MAX_INIT_SEGMENT_BYTES]);
    expect(MAX_INIT_SEGMENT_BYTES).toBeLessThanOrEqual(1024 * 1024);
  });

  it("reports a 404 and a 401 by status, and every other failure as a throw with no detail", async () => {
    const answer = (kind: MediaServerError["kind"]) =>
      stubMedia({
        authorizedBytes: () =>
          Promise.resolve(failure({ kind, causes: [] } as MediaServerError)),
      }).media;
    const notFound = await fetcherOf(answer("NotFound"), () => SESSION);
    expect(await notFound(`${ORIGIN}/a`, { headers: {} })).toMatchObject({
      ok: false,
      status: 404,
    });
    const expired = await fetcherOf(answer("SessionExpired"), () => SESSION);
    expect(await expired(`${ORIGIN}/a`, { headers: {} })).toMatchObject({
      ok: false,
      status: 401,
    });
    const redirected = await fetcherOf(answer("Redirected"), () => SESSION);
    await expect(
      redirected(`${ORIGIN}/a`, { headers: {} }),
    ).rejects.toMatchObject({ message: "No answer." });
  });

  it("traces an over-cap playlist as toolarge, a server error as servererror", async () => {
    const lines: string[] = [];
    const spy = jest
      .spyOn(console, "log")
      .mockImplementation((line: unknown) => {
        lines.push(String(line));
      });
    try {
      const answer = (causes: string[]) =>
        stubMedia({
          authorizedBytes: () =>
            Promise.resolve(
              failure({ kind: "ServerError", causes } as MediaServerError),
            ),
        }).media;
      const tooBig = await fetcherOf(answer([TOO_LARGE_CAUSE]), () => SESSION);
      await expect(
        tooBig(`${ORIGIN}/Videos/x/main.m3u8`, { headers: {} }),
      ).rejects.toThrow();
      const broken = await fetcherOf(answer([]), () => SESSION);
      await expect(
        broken(`${ORIGIN}/Videos/x/main.m3u8`, { headers: {} }),
      ).rejects.toThrow();
    } finally {
      spy.mockRestore();
    }
    const feed = lines.filter((line) => line.includes("feed:playlist"));
    expect(feed).toHaveLength(2);
    expect(feed[0]).toContain("kind=toolarge");
    expect(feed[1]).toContain("kind=servererror");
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
    keyed = false;
    climbing = false;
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
      let media = MEDIA;
      if (this.evilSegment) {
        media = media.replace("hls1/main/1.mp4", "https://evil.example/1.mp4");
      }
      if (this.keyed) media = media.replace(/x=1/g, "x=1&api_key=SECRET");
      if (this.climbing) {
        media = media.replace("hls1/main/1.mp4", "../../Users/Me/1.mp4");
      }
      const bytes = path.endsWith("main.m3u8")
        ? new TextEncoder().encode(media)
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
      authorizedBytes: (s, u, o) => server.authorizedBytes(s, u, o),
    };
    return new ServerPlaybackSource(media, () => session);
  }

  async function feed(source: ServerPlaybackSource) {
    const target = await source.describe(ITEM, 6_500);
    if (target.kind !== "hlsMse") {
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

  it("a playlist that puts the token in its URIs never gets it sent in a URL", async () => {
    const transport = new Serving();
    transport.keyed = true;
    const { outcome } = await feed(await setup(transport));

    expect(outcome).toBe("ended");
    for (const request of transport.seen) {
      expect(request.url).not.toMatch(/api_key/i);
      expect(request.url).not.toContain("SECRET");
    }
  });

  it("a playlist that climbs out of the item's folder reaches no other endpoint with the token", async () => {
    const transport = new Serving();
    transport.climbing = true;
    await expect(feed(await setup(transport))).rejects.toMatchObject({
      name: "FeederError",
    });
    // `/Users/Me` is the client's own binding call, not a byte fetch; no segment fetch may go there.
    expect(
      transport.seen.filter(
        (r) => r.as === "bytes" && r.url.includes("/Users/"),
      ),
    ).toEqual([]);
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
        authorizedBytes: (s, u, o) => server.authorizedBytes(s, u, o),
      },
      () => SESSION,
    );
    const target = await source.describe(ITEM, 0);
    if (target.kind !== "hlsMse") {
      throw new Error("setup");
    }
    await expect(
      target.fetch(target.playlistUrl, { headers: {} }),
    ).rejects.toMatchObject({ message: "No answer." });
    expect(calls).toEqual([]);
  });
});
