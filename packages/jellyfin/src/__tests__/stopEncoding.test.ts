import {
  AccessToken,
  clientIdentity,
  serverAddress,
  serverId,
  itemId,
  playSessionId,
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
  const ids = { deviceId: () => Promise.resolve("synthetic-device") };
  const api = new ApiClient(
    t,
    probe,
    ids,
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
  return { media: new MediaCalls(api, ids), session: resumed.value };
}

function kindOf(result: ServerResult<unknown>): string {
  return result.kind === "ok" ? "ok" : result.error.kind;
}

const BASE = "https://media.example/";
const SESSION = "play-session-0001";

describe("stopEncoding", () => {
  test("sends a DELETE with the device and play session in the query, and no body or content type", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(`${BASE}Videos/ActiveEncodings`, reply(204));
    const r = await media.stopEncoding(session, playSessionId(SESSION));
    expect(r).toEqual({ kind: "ok", value: undefined });
    const sent = t.requests.at(-1);
    if (sent === undefined) throw new Error("no request");
    expect(sent.method).toBe("DELETE");
    const url = new URL(sent.url);
    expect(url.pathname).toBe("/Videos/ActiveEncodings");
    expect([...url.searchParams.entries()]).toEqual([
      ["DeviceId", "synthetic-device"],
      ["PlaySessionId", SESSION],
    ]);
    expect(sent.body).toBeNull();
    expect("Content-Type" in sent.headers).toBe(false);
    expect(JSON.stringify(sent.headers)).toContain(SYNTHETIC_TOKEN);
    expect(sent.url).not.toContain(SYNTHETIC_TOKEN);
  });

  test("an encode that is already gone (404) is success", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(`${BASE}Videos/ActiveEncodings`, reply(404));
    expect(await media.stopEncoding(session, playSessionId(SESSION))).toEqual({
      kind: "ok",
      value: undefined,
    });
  });

  test("other failures are passed on: 500 is a server error", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(`${BASE}Videos/ActiveEncodings`, reply(500));
    expect(
      kindOf(await media.stopEncoding(session, playSessionId(SESSION))),
    ).toBe("ServerError");
  });

  test("a 401 is SessionExpired", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(`${BASE}Videos/ActiveEncodings`, reply(401));
    expect(
      kindOf(await media.stopEncoding(session, playSessionId(SESSION))),
    ).toBe("SessionExpired");
  });

  test("a device id provider that throws is an unknown failure with no message kept", async () => {
    const t = new Scripted();
    const { session } = await signedIn(t);
    const failing = new MediaCalls(
      new ApiClient(
        t,
        createProbe(t, 1000),
        { deviceId: () => Promise.resolve("synthetic-device") },
        clientIdentity("StationBreak", "Synthetic TV", "1.0.0"),
        1000,
      ),
      { deviceId: () => Promise.reject(new Error("secret-device-id")) },
    );
    const r = await failing.stopEncoding(session, playSessionId(SESSION));
    expect(r).toEqual({
      kind: "failure",
      error: { kind: "Unknown", causes: [] },
    });
    expect(JSON.stringify(r)).not.toContain("secret");
  });

  test("a MediaCalls built without a device id provider can't stop an encode", async () => {
    const t = new Scripted();
    const { session } = await signedIn(t);
    const bare = new MediaCalls(
      new ApiClient(
        t,
        createProbe(t, 1000),
        { deviceId: () => Promise.resolve("synthetic-device") },
        clientIdentity("StationBreak", "Synthetic TV", "1.0.0"),
        1000,
      ),
    );
    await expect(
      bare.stopEncoding(session, playSessionId(SESSION)),
    ).rejects.toThrow();
  });
});

describe("other methods keep their shape", () => {
  test("a GET sends no body or content type, a POST sends both", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(`${BASE}UserViews`, reply(200, '{"Items":[]}'));
    t.on(
      `${BASE}UserPlayedItems/0123456789abcdef0123456789abcdef`,
      reply(200, "{}"),
    );
    await media.libraries(session);
    const get = t.requests.at(-1);
    expect(get?.method).toBe("GET");
    expect(get?.body).toBeNull();
    expect(get !== undefined && "Content-Type" in get.headers).toBe(false);
    await media.markPlayed(session, itemId("0123456789abcdef0123456789abcdef"));
    const post = t.requests.at(-1);
    expect(post?.method).toBe("POST");
    expect(post?.body).toBe("");
    expect(post?.headers["Content-Type"]).toBe(
      "application/json; charset=utf-8",
    );
  });
});
