import {
  AccessToken,
  clientIdentity,
  serverAddress,
  serverId,
  deviceCapabilities,
  itemId,
  playbackRequest,
  videoCodecSupport,
  Codecs,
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

function caps() {
  return deviceCapabilities(
    new Set(["mp4", "mkv"]),
    [
      videoCodecSupport(
        Codecs.H264,
        new Set(["high"]),
        41,
        1920,
        1080,
        8,
        new Set<string>(),
      ),
    ],
    new Set(["aac", "ac3"]),
    new Set(["ac3"]),
    6,
    20_000_000,
  );
}

const answer = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    MediaSources: [
      {
        Id: "fedcba9876543210fedcba9876543210",
        Container: "mkv",
        RunTimeTicks: 36_000_000_000,
        SupportsDirectPlay: true,
        SupportsDirectStream: true,
        SupportsTranscoding: true,
        MediaStreams: [],
      },
    ],
    PlaySessionId: "play-session-0001",
    ...over,
  });

describe("playbackInfo", () => {
  test("posts the profile body to the item's PlaybackInfo, with the user in the body and the token only in the header", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(`${BASE}Items/${ITEM}/PlaybackInfo`, reply(200, answer()));
    const r = await media.playbackInfo(
      session,
      itemId(ITEM),
      playbackRequest(caps(), 90_000n, 1, null, false),
    );
    if (r.kind !== "ok") throw new Error(kindOf(r));
    const sent = t.requests.at(-1);
    if (sent === undefined) throw new Error("no request");
    expect(sent.method).toBe("POST");
    expect(sent.url).toBe(`${BASE}Items/${ITEM}/PlaybackInfo`);
    expect(sent.headers["Content-Type"]).toBe(
      "application/json; charset=utf-8",
    );
    const parsed = JSON.parse(sent.body ?? "{}") as Record<string, unknown>;
    expect(parsed.UserId).toBe("user0001");
    expect(parsed.StartTimeTicks).toBe(900_000_000);
    expect(parsed.AudioStreamIndex).toBe(1);
    expect(sent.body).not.toContain(SYNTHETIC_TOKEN);
    expect(sent.url).not.toContain(SYNTHETIC_TOKEN);
    expect(JSON.stringify(sent.headers)).toContain(SYNTHETIC_TOKEN);
  });

  test("returns the sources, the play session and URLs built from the item and session, never from the server", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(
      `${BASE}Items/${ITEM}/PlaybackInfo`,
      reply(
        200,
        answer({
          TranscodingUrl: "https://evil.example/steal?api_key=x",
          Path: "/srv/media/secret.mkv",
        }),
      ),
    );
    const r = await media.playbackInfo(
      session,
      itemId(ITEM),
      playbackRequest(caps(), 0n, null, null, false),
    );
    if (r.kind !== "ok") throw new Error(kindOf(r));
    expect(r.value.sources).toHaveLength(1);
    expect(r.value.sources[0].runtime).toBe(3_600_000n);
    expect(r.value.playSessionId?.value).toBe("play-session-0001");
    const hls = r.value.streams.hls(
      r.value.sources[0],
      null,
      null,
      caps(),
      false,
    );
    expect(hls.startsWith(`${BASE}Videos/${ITEM}/master.m3u8?`)).toBe(true);
    expect(hls).toContain("PlaySessionId=play-session-0001");
    expect(hls).not.toContain("evil");
    const dump = JSON.stringify(r.value.sources, (_k, v: unknown) =>
      typeof v === "bigint" ? v.toString() : v,
    );
    expect(dump).not.toContain("secret.mkv");
    expect(dump).not.toContain("evil");
  });

  test("an item spelled with hyphens is asked for by its plain id", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(`${BASE}Items/${ITEM}/PlaybackInfo`, reply(200, answer()));
    const r = await media.playbackInfo(
      session,
      itemId("01234567-89ab-cdef-0123-456789abcdef"),
      playbackRequest(caps(), 0n, null, null, false),
    );
    expect(kindOf(r)).toBe("ok");
  });

  test("an ErrorCode is a server error, a bad answer is NotJellyfin, a 401 is SessionExpired", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(
      `${BASE}Items/${ITEM}/PlaybackInfo`,
      reply(200, answer({ ErrorCode: "NoCompatibleStream" })),
      reply(200, "not json"),
      reply(401),
    );
    const ask = () =>
      media.playbackInfo(
        session,
        itemId(ITEM),
        playbackRequest(caps(), 0n, null, null, false),
      );
    expect(kindOf(await ask())).toBe("ServerError");
    expect(kindOf(await ask())).toBe("NotJellyfin");
    expect(kindOf(await ask())).toBe("SessionExpired");
  });

  test("an item that is not an id is rejected before any request", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    const before = t.requests.length;
    await expect(
      media.playbackInfo(
        session,
        itemId("not-an-id"),
        playbackRequest(caps(), 0n, null, null, false),
      ),
    ).rejects.toThrow(RangeError);
    expect(t.requests.length).toBe(before);
  });
});
