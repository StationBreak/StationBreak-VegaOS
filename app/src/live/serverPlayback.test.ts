import type { DescribeOptions } from "./playbackSource";
import { memoryDeviceIds } from "../session/testing";
import {
  AccessToken,
  Codecs,
  clientIdentity,
  deviceCapabilities,
  videoCodecSupport,
  type DeviceCapabilities,
  itemId,
  mediaSource,
  mediaStreamInfo,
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
import { SessionHolder } from "../session/sessionHolder";
import { makeShakaFetch, type ShakaFailure } from "./player/shakaFetch";
import {
  CONFIRM_LIMIT_MS,
  VALID_FOR_MS,
  ServerPlaybackSource,
  type ServerMedia,
  type ServerPlaybackOptions,
  MAX_FAILED_COPIES,
  MAX_ITEM_ID_CHARS,
  PREPARE_LIMIT_MS,
  WARM_BYTES_CAP,
} from "./serverPlayback";
import { DESCRIBE_TIMEOUT_MS } from "./liveTimings";
import { FALLBACK_CAPABILITIES } from "./capabilityProbe";
import { FallbackPolicy } from "./fallbackPolicy";
import { MAX_PLAYLIST_BYTES, MAX_SUBTITLE_BYTES } from "./streamFetch";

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

// What a describe resolves to when it was overtaken, or the server has no stream for it.
const NONE = { kind: "none", reason: "noStream" } as const;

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

describe("the route ladder (one computed route for the request, the URL and the report)", () => {
  const copyable = (id: string, directStream: boolean) =>
    mediaSource(
      mediaSourceId(id),
      null,
      "mkv",
      null,
      false,
      directStream,
      true,
    );

  /** A media whose PlaybackInfo answers with `sources`, recording the request each time it is asked. */
  function ladderMedia(sources: ReturnType<typeof copyable>[]) {
    const requests: { forceTranscode: boolean }[] = [];
    const { media } = stubMedia({
      playbackInfo: (_s, item, request) => {
        requests.push({ forceTranscode: request.forceTranscode });
        return Promise.resolve(
          ok(
            playbackInfo(
              item,
              playSessionId("play-1"),
              sources,
              new HlsUrls(ADDRESS, item, null),
            ),
          ),
        );
      },
    });
    return { media, requests };
  }
  const describeWith = async (
    sources: ReturnType<typeof copyable>[],
    options: ConstructorParameters<typeof ServerPlaybackSource>[2] = {},
    describeOptions?: DescribeOptions,
  ) => {
    const { media, requests } = ladderMedia(sources);
    const source = new ServerPlaybackSource(media, () => SESSION, options);
    const target = await source.describe(ITEM, 5_000, describeOptions);
    if (target.kind !== "hlsMse") throw new Error("setup");
    return { target, requests, source };
  };
  const copyParam = (url: string) => query(url).get("AllowVideoStreamCopy");

  it("is on by default: a server that can copy the video is asked for a copy, and the request, the URL and the report all say stream", async () => {
    const { target, requests } = await describeWith([
      copyable("src00001", true),
    ]);
    expect(requests).toEqual([{ forceTranscode: false }]);
    expect(copyParam(target.playlistUrl)).toBe("true");
    expect(target.report?.playMethod).toBe("DirectStream");
    expect(target.route).toBe("stream");
    // No credential travels in the URL (the token is the client's header), whatever the route.
    expect(target.playlistUrl).not.toMatch(
      /api_key|apikey|token|Authorization/i,
    );
  });

  describe("an interlaced video (the backstop for a server that offers the copy anyway)", () => {
    const withVideo = (isInterlaced: boolean | null) =>
      mediaSource(
        mediaSourceId("src00001"),
        null,
        "mkv",
        null,
        false,
        true,
        true,
        [
          mediaStreamInfo(
            0,
            "VIDEO",
            "h264",
            null,
            null,
            1920,
            1080,
            false,
            true,
            false,
            null,
            0,
            null,
            null,
            null,
            null,
            null,
            false,
            isInterlaced,
          ),
        ],
      );
    const ask = async (
      isInterlaced: boolean | null,
      options: ConstructorParameters<typeof ServerPlaybackSource>[2] = {},
    ) => {
      const { media, requests } = ladderMedia([
        withVideo(isInterlaced),
      ] as never);
      const source = new ServerPlaybackSource(media, () => SESSION, options);
      const target = await source.describe(ITEM, 5_000);
      if (target.kind !== "hlsMse") throw new Error("setup");
      return { target, requests };
    };

    it("is a transcode: the URL, the report and the route all say so, though the server offered the copy", async () => {
      const { target, requests } = await ask(true);
      // The request was the ladder's own (not forced); the decision is the app's.
      expect(requests).toEqual([{ forceTranscode: false }]);
      expect(copyParam(target.playlistUrl)).toBe("false");
      expect(target.report?.playMethod).toBe("Transcode");
      expect(target.route).toBe("transcode");
    });

    it("a progressive video, and one that does not say, are still copied", async () => {
      for (const flag of [false, null]) {
        const { target } = await ask(flag);
        expect(target.route).toBe("stream");
        expect(copyParam(target.playlistUrl)).toBe("true");
      }
    });

    it("the switch (transcodeInterlaced false) leaves it as the server said", async () => {
      const { target } = await ask(true, { transcodeInterlaced: false });
      expect(target.route).toBe("stream");
    });

    it("an interlaced video that is a transcode already stays one, with no fallback to give: a failed play makes no second request and no fallback", async () => {
      const { target, requests } = await ask(true, { ladder: true });
      expect(target.route).toBe("transcode");
      // The screen builds the attempt from the computed route (`target.route`), not from what the server offered or what was asked.
      const attempt = {
        token: 1,
        route:
          target.route === "stream"
            ? ({ route: "stream", pin: target.pin } as const)
            : ({ route: "transcode" } as const),
      };
      const policy = new FallbackPolicy();
      for (const trigger of [
        { kind: "error", failure: "player" },
        { kind: "error", failure: "stream", httpStatus: 500 },
        { kind: "landingMiss" },
      ] as const) {
        expect(policy.decide(attempt, trigger, 1)).toBeNull();
      }
      expect(requests).toEqual([{ forceTranscode: false }]);
    });

    it("an interlaced source with the ladder off is a transcode too", async () => {
      const { target } = await ask(true, { ladder: false });
      expect(target.route).toBe("transcode");
    });

    // How the two combine: a remembered failed copy forces the REQUEST (the server is asked for a transcode at once), the interlaced
    // backstop is applied to the answer by `routeOf`; whichever applies, the one `routeOf` result is the route, the URL and the report.
    it("a remembered item that is also interlaced asks for the transcode at once (forced request) and is a transcode; an interlaced one that is not remembered asks as usual and is made a transcode by the route", async () => {
      const { media, requests } = ladderMedia([withVideo(true)] as never);
      const source = new ServerPlaybackSource(media, () => SESSION, {});
      const first = await source.describe(ITEM, 0);
      if (first.kind !== "hlsMse") throw new Error("setup");
      expect(first.route).toBe("transcode");
      expect(requests).toEqual([{ forceTranscode: false }]);
      source.rememberFailedCopy(ITEM, first.sessionKey);
      const again = await source.describe(ITEM, 0);
      if (again.kind !== "hlsMse") throw new Error("setup");
      expect(again.route).toBe("transcode");
      expect(requests).toEqual([
        { forceTranscode: false },
        { forceTranscode: true },
      ]);
      expect(copyParam(again.playlistUrl)).toBe("false");
      expect(again.report?.playMethod).toBe("Transcode");
    });
  });

  describe("a copy that failed is remembered for the item (in memory, this run, this sign-in)", () => {
    const OTHER_ITEM = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const setup = (
      options: ConstructorParameters<typeof ServerPlaybackSource>[2] = {},
    ) => {
      let held: typeof SESSION | null = SESSION;
      const { media, requests } = ladderMedia([copyable("src00001", true)]);
      const source = new ServerPlaybackSource(media, () => held, options);
      return {
        source,
        requests,
        signIn: (session: typeof SESSION | null) => {
          held = session;
        },
      };
    };
    const describeOf = async (
      source: ServerPlaybackSource,
      id = ITEM,
      offsetMs = 5_000,
    ) => {
      const target = await source.describe(id, offsetMs);
      if (target.kind !== "hlsMse") throw new Error("setup");
      return target;
    };
    const route = async (
      source: ServerPlaybackSource,
      id = ITEM,
      offsetMs = 5_000,
    ) => (await describeOf(source, id, offsetMs)).route;
    /** The failure of the copy `id` as the screen reports it: under the sign-in the stream was described under. */
    const remember = async (source: ServerPlaybackSource, id = ITEM) => {
      const target = await describeOf(source, id);
      source.rememberFailedCopy(id, target.sessionKey);
    };
    const otherUser = () =>
      ({ ...SESSION, userId: userId("user0002") }) as typeof SESSION;

    it("a stream carries a non-secret key for the sign-in it was described under, the same for the same sign-in", async () => {
      const { source } = setup();
      const a = await describeOf(source);
      const b = await describeOf(source, OTHER_ITEM);
      expect(typeof a.sessionKey).toBe("number");
      expect(a.sessionKey).toBe(b.sessionKey);
    });

    it("nothing is remembered at first: a copy is asked for", async () => {
      const { source, requests } = setup();
      expect(await route(source)).toBe("stream");
      expect(requests).toEqual([{ forceTranscode: false }]);
    });

    it("after a failed copy, the item goes straight to a transcode on its first attempt: the request is forced, no copy is asked for", async () => {
      const { source, requests } = setup();
      await remember(source);
      expect(await route(source)).toBe("transcode");
      expect(requests).toEqual([
        { forceTranscode: false },
        { forceTranscode: true },
      ]);
    });

    it("a seek and a later tune of the same item use it too, and another item is unaffected", async () => {
      const { source } = setup();
      await remember(source);
      expect(await route(source, ITEM, 0)).toBe("transcode");
      expect(await route(source, ITEM, 90_000)).toBe("transcode");
      expect(await route(source, OTHER_ITEM)).toBe("stream");
    });

    it("a release (a slate, the background) does not forget it", async () => {
      const { source } = setup();
      await remember(source);
      source.release();
      expect(await route(source)).toBe("transcode");
    });

    it("a sign-out forgets it, even if the very same session comes back", async () => {
      const { source, signIn } = setup();
      await remember(source);
      expect(await route(source)).toBe("transcode");
      signIn(null);
      // The source sees no session (a describe with none, or the explicit hook), and the same session then returns.
      await source.describe(ITEM, 0);
      signIn(SESSION);
      expect(await route(source)).toBe("stream");
    });

    it("the explicit hook (forgetFailedCopies, from the sign-out path) forgets it too", async () => {
      const { source } = setup();
      await remember(source);
      source.forgetFailedCopies();
      expect(await route(source)).toBe("stream");
    });

    it("a different user on the same server starts from none", async () => {
      const { source, signIn } = setup();
      await remember(source);
      signIn(otherUser());
      expect(await route(source)).toBe("stream");
    });

    it("a failure that arrives after the user changed is not recorded against the new one", async () => {
      const { source, signIn } = setup();
      const target = await describeOf(source);
      signIn(otherUser());
      source.rememberFailedCopy(ITEM, target.sessionKey);
      expect(await route(source)).toBe("stream");
      // Nor does it come back with the first user: the key is gone from the source.
      signIn(SESSION);
      expect(await route(source)).toBe("stream");
    });

    it("a failure with no key, or while no one is signed in, is ignored", async () => {
      const { source, signIn } = setup();
      source.rememberFailedCopy(ITEM, undefined);
      expect(await route(source)).toBe("stream");
      const target = await describeOf(source);
      signIn(null);
      source.rememberFailedCopy(ITEM, target.sessionKey);
      signIn(SESSION);
      expect(await route(source)).toBe("stream");
    });

    it("holds no session: nothing of the session is kept by the memory", async () => {
      const { source } = setup();
      await remember(source);
      expect(Object.values(source)).not.toContain(SESSION);
    });

    it("is bounded: the oldest remembered is forgotten first, and the newest stay", async () => {
      const { source } = setup();
      const id = (n: number) => n.toString(16).padStart(32, "0");
      const key = (await describeOf(source)).sessionKey;
      for (let n = 0; n < MAX_FAILED_COPIES + 1; n++) {
        source.rememberFailedCopy(id(n), key);
      }
      expect(await route(source, id(0))).toBe("stream");
      expect(await route(source, id(MAX_FAILED_COPIES))).toBe("transcode");
    });

    it("remembering the same item again does not grow it or push the others out", async () => {
      const { source } = setup();
      const id = (n: number) => n.toString(16).padStart(32, "0");
      const key = (await describeOf(source)).sessionKey;
      for (let n = 0; n < MAX_FAILED_COPIES; n++) {
        source.rememberFailedCopy(id(n), key);
      }
      for (let i = 0; i < 5; i++) {
        source.rememberFailedCopy(id(MAX_FAILED_COPIES - 1), key);
      }
      expect(await route(source, id(0))).toBe("transcode");
    });

    it("the switch (rememberFailedCopies false) turns it off", async () => {
      const { source } = setup({ rememberFailedCopies: false });
      await remember(source);
      expect(await route(source)).toBe("stream");
    });

    it("keeps only a short item id: a string that is not an id, or is long, is no memory of anything", async () => {
      const { source } = setup();
      const key = (await describeOf(source)).sessionKey;
      source.rememberFailedCopy("not an item id", key);
      source.rememberFailedCopy("a".repeat(MAX_ITEM_ID_CHARS + 1), key);
      expect(await route(source)).toBe("stream");
      expect(await route(source, "a".repeat(MAX_ITEM_ID_CHARS + 1))).toBe(
        "stream",
      );
    });
  });

  describe("the neighbours' look-ahead (prepare): PlaybackInfo asked ahead, no player, no stream", () => {
    const NEXT_ITEM = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    const THIRD_ITEM = "cccccccccccccccccccccccccccccccc";
    const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

    function rig(
      options: ConstructorParameters<typeof ServerPlaybackSource>[2] = {},
      over: Partial<ServerMedia> = {},
    ) {
      const asked: { item: string; forceTranscode: boolean }[] = [];
      let n = 0;
      let held: typeof SESSION | null = SESSION;
      const { media, stopped } = stubMedia({
        playbackInfo: (_s, item, request) => {
          asked.push({
            item: item.value,
            forceTranscode: request.forceTranscode,
          });
          return Promise.resolve(
            ok(
              playbackInfo(
                item,
                playSessionId(`play-${++n}`),
                [copyable("src00001", true)],
                new HlsUrls(ADDRESS, item, null),
              ),
            ),
          );
        },
        ...over,
      });
      const source = new ServerPlaybackSource(media, () => held, options);
      return {
        source,
        asked,
        stopped,
        signIn: (session: typeof SESSION | null) => {
          held = session;
        },
      };
    }
    const describeOf = async (
      source: ServerPlaybackSource,
      id = ITEM,
      offsetMs = 5_000,
    ) => {
      const target = await source.describe(id, offsetMs);
      if (target.kind !== "hlsMse") throw new Error("setup");
      return target;
    };

    it("a prepared item is described without a second PlaybackInfo request, with the offset of the real tune", async () => {
      const { source, asked } = rig();
      source.prepare(NEXT_ITEM, 60_000);
      await flush();
      expect(asked).toEqual([{ item: NEXT_ITEM, forceTranscode: false }]);
      const target = await describeOf(source, NEXT_ITEM, 123_000);
      expect(asked).toHaveLength(1);
      expect(target.startOffsetMs).toBe(123_000);
      expect(target.route).toBe("stream");
      // The stream's own URL carries the prepared PlaySession (the one the server made for the look-ahead).
      expect(target.playlistUrl).toContain("PlaySessionId=play-1");
    });

    it("an item that was not prepared is asked for as usual", async () => {
      const { source, asked } = rig();
      source.prepare(NEXT_ITEM, 60_000);
      await flush();
      await describeOf(source, ITEM);
      expect(asked.map((a) => a.item)).toEqual([NEXT_ITEM, ITEM]);
    });

    it("a tune drops every other prepared target and stops its PlaySession; the one used is not stopped", async () => {
      const { source, stopped } = rig();
      source.prepare(NEXT_ITEM, 60_000);
      source.prepare(THIRD_ITEM, 60_000);
      await flush();
      await describeOf(source, NEXT_ITEM);
      expect(stopped).toEqual(["play-2"]);
    });

    it("a prepared target is used once", async () => {
      const { source, asked } = rig();
      source.prepare(NEXT_ITEM, 60_000);
      await flush();
      await describeOf(source, NEXT_ITEM);
      await describeOf(source, NEXT_ITEM);
      expect(asked.map((a) => a.item)).toEqual([NEXT_ITEM, NEXT_ITEM]);
    });

    it("a release (a slate, the background, a sign-out under way) drops them and stops their PlaySessions", async () => {
      const { source, stopped } = rig();
      source.prepare(NEXT_ITEM, 60_000);
      source.prepare(THIRD_ITEM, 60_000);
      await flush();
      source.release();
      expect(stopped.sort()).toEqual(["play-1", "play-2"]);
    });

    it("is bounded to two targets: a third drops the oldest and stops its PlaySession", async () => {
      const { source, asked, stopped } = rig();
      source.prepare(NEXT_ITEM, 60_000);
      await flush();
      source.prepare(THIRD_ITEM, 60_000);
      await flush();
      source.prepare(ITEM, 60_000);
      await flush();
      expect(asked).toHaveLength(3);
      expect(stopped).toEqual(["play-1"]);
      // The oldest is gone: asking for it asks the server again.
      await describeOf(source, NEXT_ITEM);
      expect(asked).toHaveLength(4);
    });

    it("preparing the same item again asks nothing more", async () => {
      const { source, asked } = rig();
      source.prepare(NEXT_ITEM, 60_000);
      await flush();
      source.prepare(NEXT_ITEM, 60_000);
      await flush();
      expect(asked).toHaveLength(1);
    });

    it("lives until its block ends, however long that is (#814), and is stopped when it expires unused", async () => {
      jest.useFakeTimers();
      try {
        const { source, stopped, asked } = rig({ now: () => Date.now() });
        source.prepare(NEXT_ITEM, 3_600_000);
        source.prepare(THIRD_ITEM, 10_000);
        await jest.advanceTimersByTimeAsync(0);
        await jest.advanceTimersByTimeAsync(10_001);
        expect(stopped).toEqual(["play-2"]);
        await jest.advanceTimersByTimeAsync(600_000);
        const before = asked.length;
        await source.describe(NEXT_ITEM, 0);
        expect(asked.length).toBe(before);
      } finally {
        jest.useRealTimers();
      }
    });

    it("a target whose lifetime is over is not used, even if its timer has not run", async () => {
      jest.useFakeTimers({ doNotFake: ["setTimeout", "clearTimeout"] });
      try {
        const { source, asked } = rig({ now: () => Date.now() });
        source.prepare(NEXT_ITEM, 60_000);
        await flush();
        jest.setSystemTime(Date.now() + 60_001);
        await describeOf(source, NEXT_ITEM);
        expect(asked).toHaveLength(2);
      } finally {
        jest.useRealTimers();
      }
    });

    it("the failed-copy memory wins: a remembered item is prepared as a transcode, and a prepared copy is not used for it", async () => {
      const { source, asked, stopped } = rig();
      const first = await describeOf(source, ITEM);
      source.rememberFailedCopy(NEXT_ITEM, first.sessionKey);
      source.prepare(NEXT_ITEM, 60_000);
      await flush();
      expect(asked.at(-1)).toEqual({ item: NEXT_ITEM, forceTranscode: true });
      const target = await describeOf(source, NEXT_ITEM);
      expect(target.route).toBe("transcode");
      expect(asked.filter((a) => a.item === NEXT_ITEM)).toHaveLength(1);
      expect(stopped).not.toContain("play-2");
      // And the other way: prepared as a copy, then remembered: the prepared copy is dropped and the server is asked for a transcode.
      source.prepare(THIRD_ITEM, 60_000);
      await flush();
      source.rememberFailedCopy(THIRD_ITEM, target.sessionKey);
      const again = await describeOf(source, THIRD_ITEM);
      expect(again.route).toBe("transcode");
      expect(asked.at(-1)).toEqual({ item: THIRD_ITEM, forceTranscode: true });
      expect(stopped).toContain("play-3");
    });

    it("a target is used only by the sign-in it was made for: another sign-in asks again, and the old one is dropped", async () => {
      const { source, asked, signIn } = rig();
      source.prepare(NEXT_ITEM, 60_000);
      await flush();
      signIn({ ...SESSION, userId: userId("user0002") } as typeof SESSION);
      await describeOf(source, NEXT_ITEM);
      expect(asked).toHaveLength(2);
    });

    it("the sign-out hook (forgetFailedCopies) drops them", async () => {
      const { source, asked } = rig();
      source.prepare(NEXT_ITEM, 60_000);
      await flush();
      source.forgetFailedCopies();
      await describeOf(source, NEXT_ITEM);
      expect(asked).toHaveLength(2);
    });

    it("a look-ahead that fails is silent: nothing thrown, no sign-out, no card, nothing kept", async () => {
      const expired = jest.fn();
      const { source, asked } = rig(
        { onSessionExpired: expired },
        {
          playbackInfo: () =>
            Promise.resolve(
              failure({
                kind: "SessionExpired",
                causes: [],
              } as MediaServerError),
            ),
        },
      );
      source.prepare(NEXT_ITEM, 60_000);
      await flush();
      expect(expired).not.toHaveBeenCalled();
      expect(asked).toEqual([]);
      const rejecting = rig(
        {},
        { playbackInfo: () => Promise.reject(new Error("synthetic")) },
      );
      rejecting.source.prepare(NEXT_ITEM, 60_000);
      await flush();
    });

    it("a look-ahead overtaken by a tune or a release before it answers is stopped when it lands, and kept by nobody", async () => {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      // The answer is held: a rig whose PlaybackInfo waits.
      const held = rig(
        {},
        {
          playbackInfo: async (_s, item) => {
            await gate;
            return ok(
              playbackInfo(
                item,
                playSessionId("play-late"),
                [copyable("src00001", true)],
                new HlsUrls(ADDRESS, item, null),
              ),
            );
          },
        },
      );
      held.source.prepare(NEXT_ITEM, 60_000);
      // The request is in flight (held) when the release comes.
      await flush();
      held.source.release();
      release();
      await flush();
      expect(held.stopped).toEqual(["play-late"]);
    });

    it("in-flight look-aheads count toward the bound: three items asked before any answer lands leave at most two requests, entries and PlaySessions", async () => {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      let n = 0;
      const requested: string[] = [];
      const { source, stopped } = rig(
        {},
        {
          playbackInfo: async (_s, item) => {
            requested.push(item.value);
            await gate;
            return ok(
              playbackInfo(
                item,
                playSessionId(`play-${++n}`),
                [copyable("src00001", true)],
                new HlsUrls(ADDRESS, item, null),
              ),
            );
          },
        },
      );
      source.prepare(NEXT_ITEM, 60_000);
      source.prepare(THIRD_ITEM, 60_000);
      source.prepare(ITEM, 60_000);
      await flush();
      expect(requested).toHaveLength(2);
      release();
      await flush();
      // Two entries, two PlaySessions, none stopped; the third item asks the server as usual.
      expect(stopped).toEqual([]);
      const before = requested.length;
      await describeOf(source, NEXT_ITEM);
      expect(requested).toHaveLength(before);
      // A tune used one and dropped the other (stopped); the item that was refused asks the server as usual.
      expect(stopped).toEqual(["play-2"]);
      await describeOf(source, ITEM);
      expect(requested).toHaveLength(before + 1);
    });

    it("with one landed and one in flight, a new item makes room by dropping the landed one (stopped), not by exceeding the bound", async () => {
      let release!: () => void;
      let gated = false;
      const gate = new Promise<void>((resolve) => (release = resolve));
      let n = 0;
      const requested: string[] = [];
      const { source, stopped } = rig(
        {},
        {
          playbackInfo: async (_s, item) => {
            requested.push(item.value);
            if (gated) await gate;
            gated = true;
            return ok(
              playbackInfo(
                item,
                playSessionId(`play-${++n}`),
                [copyable("src00001", true)],
                new HlsUrls(ADDRESS, item, null),
              ),
            );
          },
        },
      );
      source.prepare(NEXT_ITEM, 60_000);
      await flush();
      source.prepare(THIRD_ITEM, 60_000);
      await flush();
      // NEXT_ITEM landed, THIRD_ITEM is in flight: asking for ITEM drops the landed one and is requested.
      source.prepare(ITEM, 60_000);
      await flush();
      expect(requested).toHaveLength(3);
      expect(stopped).toEqual(["play-1"]);
      release();
      await flush();
    });

    it("a tune ends the look-aheads in flight: they no longer count toward the bound, so two new ones are made, and the old answers are stopped when they land", async () => {
      const FOURTH = "dddddddddddddddddddddddddddddddd";
      const FIFTH = "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      let n = 0;
      const requested: string[] = [];
      const held = new Set([NEXT_ITEM, THIRD_ITEM]);
      // The PlaySession each item was given, recorded as the answer is made (answers are numbered as they land).
      const playOf = new Map<string, string>();
      const { source, stopped } = rig(
        {},
        {
          playbackInfo: async (_s, item) => {
            requested.push(item.value);
            if (held.has(item.value)) await gate;
            const play = `play-${++n}`;
            playOf.set(item.value, play);
            return ok(
              playbackInfo(
                item,
                playSessionId(play),
                [copyable("src00001", true)],
                new HlsUrls(ADDRESS, item, null),
              ),
            );
          },
        },
      );
      source.prepare(NEXT_ITEM, 60_000);
      source.prepare(THIRD_ITEM, 60_000);
      await flush();
      // A tune (any describe) ends them.
      await describeOf(source, ITEM);
      source.prepare(FOURTH, 60_000);
      source.prepare(FIFTH, 60_000);
      await flush();
      expect(
        requested.filter((id) => id === FOURTH || id === FIFTH),
      ).toHaveLength(2);
      release();
      await flush();
      // The two old answers landed after the tune: both stopped, not kept.
      expect([...stopped].sort()).toEqual(
        [playOf.get(NEXT_ITEM), playOf.get(THIRD_ITEM)].sort(),
      );
      // And the later ones (the tune's own item, the fourth and the fifth) were not stopped.
      for (const id of [ITEM, FOURTH, FIFTH]) {
        expect(stopped).not.toContain(playOf.get(id));
      }
    });

    it("a release ends the look-aheads in flight the same way", async () => {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      let n = 0;
      const requested: string[] = [];
      const { source, stopped } = rig(
        {},
        {
          playbackInfo: async (_s, item) => {
            requested.push(item.value);
            await gate;
            return ok(
              playbackInfo(
                item,
                playSessionId(`play-${++n}`),
                [copyable("src00001", true)],
                new HlsUrls(ADDRESS, item, null),
              ),
            );
          },
        },
      );
      source.prepare(NEXT_ITEM, 60_000);
      source.prepare(THIRD_ITEM, 60_000);
      await flush();
      source.release();
      source.prepare(ITEM, 60_000);
      await flush();
      expect(requested).toEqual([NEXT_ITEM, THIRD_ITEM, ITEM]);
      release();
      await flush();
      expect(stopped.sort()).toEqual(["play-1", "play-2"]);
    });

    it("a look-ahead given up (limit) while its capabilities are still being read makes no request when they arrive", async () => {
      jest.useFakeTimers();
      try {
        let resolveCaps!: (c: typeof FALLBACK_CAPABILITIES) => void;
        const caps = new Promise<typeof FALLBACK_CAPABILITIES>(
          (resolve) => (resolveCaps = resolve),
        );
        const { source, asked } = rig({
          capabilities: () => caps,
          now: () => Date.now(),
        });
        source.prepare(NEXT_ITEM, 120_000);
        await jest.advanceTimersByTimeAsync(PREPARE_LIMIT_MS + 1);
        resolveCaps(FALLBACK_CAPABILITIES);
        await jest.advanceTimersByTimeAsync(0);
        expect(asked).toEqual([]);
      } finally {
        jest.useRealTimers();
      }
    });

    it("a look-ahead that never answers is given up after its limit: the item can be prepared again, and a late answer is stopped", async () => {
      jest.useFakeTimers();
      try {
        let calls = 0;
        const answers: Array<(v: unknown) => void> = [];
        const { source, stopped } = rig(
          { now: () => Date.now() },
          {
            playbackInfo: (_s, item) => {
              calls += 1;
              const mine = calls;
              return new Promise((resolve) => {
                answers.push(() =>
                  resolve(
                    ok(
                      playbackInfo(
                        item,
                        playSessionId(`play-late-${mine}`),
                        [copyable("src00001", true)],
                        new HlsUrls(ADDRESS, item, null),
                      ),
                    ),
                  ),
                );
              });
            },
          },
        );
        source.prepare(NEXT_ITEM, 120_000);
        await jest.advanceTimersByTimeAsync(0);
        expect(calls).toBe(1);
        // Still in flight: preparing again asks nothing.
        source.prepare(NEXT_ITEM, 120_000);
        await jest.advanceTimersByTimeAsync(0);
        expect(calls).toBe(1);
        await jest.advanceTimersByTimeAsync(PREPARE_LIMIT_MS + 1);
        source.prepare(NEXT_ITEM, 120_000);
        await jest.advanceTimersByTimeAsync(0);
        expect(calls).toBe(2);
        // The first answer comes at last: nobody wants it, its PlaySession is stopped.
        answers[0](undefined);
        await jest.advanceTimersByTimeAsync(0);
        expect(stopped).toEqual(["play-late-1"]);
      } finally {
        jest.useRealTimers();
      }
    });

    it("a prepared answer with no source (no stream) stops its PlaySession when it is used", async () => {
      const { source, stopped } = rig(
        {},
        {
          playbackInfo: (_s, item) =>
            Promise.resolve(
              ok(
                playbackInfo(
                  item,
                  playSessionId("play-empty"),
                  [],
                  new HlsUrls(ADDRESS, item, null),
                ),
              ),
            ),
        },
      );
      source.prepare(NEXT_ITEM, 60_000);
      await flush();
      const target = await source.describe(NEXT_ITEM, 0);
      expect(target).toEqual({ kind: "none", reason: "noStream" });
      expect(stopped).toEqual(["play-empty"]);
    });

    it("a release before the request is made makes no request at all", async () => {
      const { source, asked } = rig();
      source.prepare(NEXT_ITEM, 60_000);
      source.release();
      await flush();
      expect(asked).toEqual([]);
    });

    it("the next programme is kept apart from the neighbours, past their lifetime, and through a release that keeps it", async () => {
      jest.useFakeTimers();
      try {
        const { source, asked } = rig({ now: () => Date.now() });
        source.prepare(NEXT_ITEM, 55_000, false, true);
        await jest.advanceTimersByTimeAsync(0);
        // Two neighbours fill their own bound, and do not push it out.
        source.prepare(ITEM, 30_000);
        source.prepare("c".repeat(32), 30_000);
        await jest.advanceTimersByTimeAsync(30_001);
        source.release(true);
        const before = asked.length;
        await source.describe(NEXT_ITEM, 0);
        expect(asked.length).toBe(before);
      } finally {
        jest.useRealTimers();
      }
    });

    it("a next programme still being asked at a release that keeps it lands and is used", async () => {
      let land: () => void = () => undefined;
      let calls = 0;
      const { source } = rig(
        {},
        {
          playbackInfo: (_s, item) => {
            calls += 1;
            return new Promise((resolve) => {
              land = () =>
                resolve(
                  ok(
                    playbackInfo(
                      item,
                      playSessionId("play-next"),
                      [copyable("src00001", true)],
                      new HlsUrls(ADDRESS, item, null),
                    ),
                  ),
                );
            });
          },
        },
      );
      source.prepare(NEXT_ITEM, 55_000, false, true);
      await flush();
      source.release(true);
      land();
      await flush();
      expect((await source.describe(NEXT_ITEM, 0)).kind).toBe("hlsMse");
      expect(calls).toBe(1);
      source.release();
    });

    it("asking again for the next programme already held asks the server nothing", async () => {
      const { source, asked, stopped } = rig();
      source.prepare(NEXT_ITEM, 55_000, false, true);
      await flush();
      const before = asked.length;
      source.prepare(NEXT_ITEM, 55_000, false, true);
      await flush();
      expect(asked.length).toBe(before);
      expect(stopped).toEqual([]);
      source.release();
    });

    it("a plain release drops the next programme's answer too", async () => {
      const { source, asked } = rig();
      source.prepare(NEXT_ITEM, 55_000, false, true);
      await flush();
      source.release();
      const before = asked.length;
      await source.describe(NEXT_ITEM, 0);
      expect(asked.length).toBe(before + 1);
    });

    it("the switch (warmNeighbours false) asks nothing", async () => {
      const { source, asked } = rig({ warmNeighbours: false });
      source.prepare(NEXT_ITEM, 60_000);
      await flush();
      expect(asked).toEqual([]);
    });

    it("ignores an id that is not an item id, a long one, and no session", async () => {
      const { source, asked, signIn } = rig();
      source.prepare("not an item id", 60_000);
      source.prepare("a".repeat(MAX_ITEM_ID_CHARS + 1), 60_000);
      signIn(null);
      source.prepare(NEXT_ITEM, 60_000);
      source.prepare(NEXT_ITEM, 0);
      await flush();
      expect(asked).toEqual([]);
    });

    it("holds no session: only numbers and ids", async () => {
      const { source } = rig();
      source.prepare(NEXT_ITEM, 60_000);
      await flush();
      expect(Object.values(source)).not.toContain(SESSION);
    });

    it("prints only fixed words and whole numbers", async () => {
      const lines: string[] = [];
      const spy = jest
        .spyOn(console, "log")
        .mockImplementation((l: unknown) => {
          lines.push(String(l));
        });
      try {
        const { source } = rig();
        source.prepare(NEXT_ITEM, 60_000);
        await flush();
        await describeOf(source, NEXT_ITEM);
        await describeOf(source, ITEM);
      } finally {
        spy.mockRestore();
      }
      expect(lines.filter((l) => l.includes("tune:prepared"))).toEqual([
        "[sb-debug] tune:prepared kind=hit",
        "[sb-debug] tune:prepared kind=miss",
      ]);
    });
  });

  describe("the neighbour's bytes (Level 2: playlists, init and first segment kept ahead; still no player)", () => {
    // Every source a test makes is released at its end: a request left hanging would otherwise fire its 10 s limit after the run.
    const made: ServerPlaybackSource[] = [];
    afterEach(() => {
      for (const source of made.splice(0)) source.release();
    });
    const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
    const NEXT = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    const MASTER_TEXT = [
      "#EXTM3U",
      "#EXT-X-STREAM-INF:BANDWIDTH=2000000",
      "main.m3u8?MediaSourceId=src00001&PlaySessionId=play-1",
    ].join("\n");
    const MEDIA_TEXT = [
      "#EXTM3U",
      '#EXT-X-MAP:URI="-1.mp4?runtimeTicks=0"',
      "#EXTINF:6.0,",
      "0.mp4?runtimeTicks=0",
      "#EXTINF:6.0,",
      "1.mp4?runtimeTicks=60000000",
    ].join("\n");
    const text = (t: string) => new TextEncoder().encode(t);
    const INIT = new Uint8Array([1, 2, 3]);
    const SEG = new Uint8Array(1000);

    /** A server whose playlists and segments are the ones above; `asked` is every authorised byte request, in order. */
    function warmRig(
      options: ConstructorParameters<typeof ServerPlaybackSource>[2] = {},
      answer?: (
        url: string,
      ) => Promise<
        ReturnType<typeof ok<Uint8Array>> | ReturnType<typeof failure>
      >,
      sources = [copyable("src00001", true)],
      current: () => Session = () => SESSION,
    ) {
      const asked: string[] = [];
      const stopped: string[] = [];
      const signals: Array<AbortSignal | undefined> = [];
      let n = 0;
      const media: ServerMedia = {
        playbackInfo: (_s, item) =>
          Promise.resolve(
            ok(
              playbackInfo(
                item,
                playSessionId(`play-${++n}`),
                sources,
                new HlsUrls(ADDRESS, item, null),
              ),
            ),
          ),
        stopEncoding: (_s, play) => {
          stopped.push(play.value);
          return Promise.resolve(ok(undefined));
        },
        authorizedBytes: (_s, url, opts) => {
          asked.push(url);
          signals.push(opts?.signal);
          if (answer !== undefined) return answer(url) as never;
          const path = new URL(url).pathname;
          if (path.endsWith("master.m3u8"))
            return Promise.resolve(ok(text(MASTER_TEXT)));
          if (path.endsWith("main.m3u8"))
            return Promise.resolve(ok(text(MEDIA_TEXT)));
          if (path.endsWith("-1.mp4")) return Promise.resolve(ok(INIT));
          return Promise.resolve(ok(SEG));
        },
      };
      const source = new ServerPlaybackSource(media, current, {
        warmNeighbourBytes: true,
        ...options,
      });
      made.push(source);
      return { source, asked, stopped, signals };
    }
    const names = (urls: string[]) =>
      urls.map((u) => new URL(u).pathname.split("/").pop());

    it("after the look-ahead lands, the master, the first variant's playlist, its init and its first segment are fetched, in that order", async () => {
      const { source, asked } = warmRig();
      source.prepare(NEXT, 60_000, true);
      await flush();
      await flush();
      expect(names(asked)).toEqual([
        "master.m3u8",
        "main.m3u8",
        "-1.mp4",
        "0.mp4",
      ]);
    });

    it("a tune's fetch hands its abort signal to the server call, so a given-up tune cuts the request (#484)", async () => {
      const { source, signals } = warmRig();
      const target = await source.describe(NEXT, 0);
      if (target.kind !== "hlsMse") throw new Error("setup");
      const signal = new AbortController().signal;
      const url = target.playlistUrl;
      await target.fetch(url, { headers: {}, playlist: true, signal });
      expect(signals[signals.length - 1]).toBe(signal);
    });

    it("the flip's stream is answered from them, each once, and anything else goes to the server", async () => {
      const { source, asked } = warmRig();
      source.prepare(NEXT, 60_000, true);
      await flush();
      await flush();
      const warmed = asked.length;
      const target = await source.describe(NEXT, 0);
      if (target.kind !== "hlsMse") throw new Error("setup");
      const fetch = target.fetch;
      for (const url of asked.slice(0, 4)) {
        const isPlaylist = new URL(url).pathname.endsWith(".m3u8");
        const answer = await fetch(url, { headers: {}, playlist: isPlaylist });
        expect(answer.ok).toBe(true);
      }
      // All four came from the kept bytes: nothing more was asked of the server.
      expect(asked).toHaveLength(warmed);
      // A second ask of one, or a URL that was not kept, is a normal fetch.
      await fetch(asked[3], { headers: {} });
      await fetch(`${ORIGIN}/Videos/${NEXT}/1.mp4?runtimeTicks=60000000`, {
        headers: {},
      });
      expect(asked).toHaveLength(warmed + 2);
    });

    it("the next programme's are fetched with the neighbour switch off, and dropping it stops its PlaySession", async () => {
      const { source, asked, stopped } = warmRig({ warmNeighbourBytes: false });
      source.prepare(NEXT, 55_000, false, true);
      await flush();
      await flush();
      expect(names(asked)).toEqual([
        "master.m3u8",
        "main.m3u8",
        "-1.mp4",
        "0.mp4",
      ]);
      source.dropNextUp();
      expect(stopped).toEqual(["play-1"]);
      // Gone: the tune asks again.
      const target = await source.describe(NEXT, 0);
      if (target.kind !== "hlsMse") throw new Error("setup");
      expect(target.report?.playSessionId?.value).toBe("play-2");
    });

    it("release(true) keeps the next programme and stops the neighbour's", async () => {
      const { source, stopped } = warmRig();
      source.prepare(NEXT, 60_000);
      await flush();
      source.prepare(ITEM, 55_000, false, true);
      await flush();
      source.release(true);
      expect(stopped).toEqual(["play-1"]);
    });

    it("dropping the next programme leaves a neighbour's answer", async () => {
      const { source, stopped } = warmRig();
      source.prepare(NEXT, 60_000);
      await flush();
      source.dropNextUp();
      expect(stopped).toEqual([]);
    });

    it("not unless asked: a look-ahead with no warm flag fetches nothing but the PlaybackInfo", async () => {
      const { source, asked } = warmRig();
      source.prepare(NEXT, 60_000);
      await flush();
      await flush();
      expect(asked).toEqual([]);
    });

    it("never for a transcode: a remembered item, an interlaced one, a ladder that is off, are not fetched", async () => {
      const remembered = warmRig();
      const first = await remembered.source.describe(ITEM, 0);
      if (first.kind !== "hlsMse") throw new Error("setup");
      remembered.source.rememberFailedCopy(NEXT, first.sessionKey);
      remembered.asked.length = 0;
      remembered.source.prepare(NEXT, 60_000, true);
      await flush();
      await flush();
      expect(remembered.asked).toEqual([]);
      const off = warmRig({ ladder: false });
      off.source.prepare(NEXT, 60_000, true);
      await flush();
      await flush();
      expect(off.asked).toEqual([]);
      const interlaced = warmRig({}, undefined, [
        mediaSource(
          mediaSourceId("src00001"),
          null,
          "mkv",
          null,
          false,
          true,
          true,
          [
            mediaStreamInfo(
              0,
              "VIDEO",
              "h264",
              null,
              null,
              1920,
              1080,
              false,
              true,
              false,
              null,
              0,
              null,
              null,
              null,
              null,
              null,
              false,
              true,
            ),
          ],
        ),
      ]);
      interlaced.source.prepare(NEXT, 60_000, true);
      await flush();
      await flush();
      expect(interlaced.asked).toEqual([]);
    });

    it("stops when the look-ahead is ended meanwhile (a release): the playlist after the master is never asked", async () => {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      const { source, asked } = warmRig({}, async (url) => {
        if (new URL(url).pathname.endsWith("master.m3u8")) {
          await gate;
          return ok(text(MASTER_TEXT));
        }
        return ok(SEG);
      });
      source.prepare(NEXT, 60_000, true);
      await flush();
      await flush();
      source.release();
      release();
      await flush();
      await flush();
      expect(names(asked)).toEqual(["master.m3u8"]);
    });

    it("the kept bytes go with their target: a release, a tune that does not use it, and a sign-out drop them", async () => {
      const { source, asked } = warmRig();
      source.prepare(NEXT, 60_000, true);
      await flush();
      await flush();
      const warmed = asked.length;
      source.release();
      const target = await source.describe(NEXT, 0);
      if (target.kind !== "hlsMse") throw new Error("setup");
      await target.fetch(asked[0], { headers: {}, playlist: true });
      expect(asked).toHaveLength(warmed + 1);
    });

    it("is bounded to about 8 MiB: a segment that does not fit is not kept, and no request may exceed what is left", async () => {
      const limits: Array<number | undefined> = [];
      // A media that records the size limit of each request and answers a huge first segment.
      const media: ServerMedia = {
        playbackInfo: (_s, item) =>
          Promise.resolve(
            ok(
              playbackInfo(
                item,
                playSessionId("play-9"),
                [copyable("src00001", true)],
                new HlsUrls(ADDRESS, item, null),
              ),
            ),
          ),
        stopEncoding: () => Promise.resolve(ok(undefined)),
        authorizedBytes: (_s, url, opts) => {
          limits.push(opts?.maxBytes);
          const path = new URL(url).pathname;
          if (path.endsWith("master.m3u8"))
            return Promise.resolve(ok(text(MASTER_TEXT)));
          if (path.endsWith("main.m3u8"))
            return Promise.resolve(ok(text(MEDIA_TEXT)));
          if (path.endsWith("-1.mp4"))
            return Promise.resolve(ok(new Uint8Array(WARM_BYTES_CAP - 1000)));
          return Promise.resolve(ok(new Uint8Array(1000)));
        },
      };
      const capped = new ServerPlaybackSource(media, () => SESSION, {
        warmNeighbourBytes: true,
      });
      capped.prepare(NEXT, 60_000, true);
      await flush();
      await flush();
      // The init took nearly everything: the segment's request was limited to what was left (under 1000 bytes), and its 1000 bytes did not fit.
      expect(limits.every((l) => l === undefined || l <= WARM_BYTES_CAP)).toBe(
        true,
      );
      expect(limits[limits.length - 1]).toBeLessThanOrEqual(1000);
      // Released at the end: the target's lifetime timer must not fire after the run.
      capped.release();
    });

    it("is silent: a failing or throwing fetch, or a playlist that is not one, keeps nothing and signs nobody out", async () => {
      const expired = jest.fn();
      const failing = warmRig({ onSessionExpired: expired }, () =>
        Promise.resolve(
          failure({ kind: "SessionExpired", causes: [] } as MediaServerError),
        ),
      );
      failing.source.prepare(NEXT, 60_000, true);
      await flush();
      await flush();
      expect(expired).not.toHaveBeenCalled();
      const throwing = warmRig({}, () =>
        Promise.reject(new Error("synthetic")),
      );
      throwing.source.prepare(NEXT, 60_000, true);
      await flush();
      await flush();
      const junk = warmRig({}, () =>
        Promise.resolve(ok(text("not a playlist"))),
      );
      junk.source.prepare(NEXT, 60_000, true);
      await flush();
      await flush();
      expect(junk.asked).toHaveLength(1);
      // The look-ahead's own answer is still kept: a tune uses it.
      const target = await junk.source.describe(NEXT, 0);
      expect(target.kind).toBe("hlsMse");
    });

    it("a URL the playlist names on another origin is refused by the authorised fetch and nothing is kept", async () => {
      const { source, asked } = warmRig({}, async (url) => {
        if (new URL(url).pathname.endsWith("master.m3u8")) {
          return ok(
            text(
              "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nhttps://evil.example/x.m3u8",
            ),
          );
        }
        return failure({
          kind: "InvalidAddress",
          causes: [],
        } as MediaServerError);
      });
      source.prepare(NEXT, 60_000, true);
      await flush();
      await flush();
      // The only requests are through `authorizedBytes` (which checks the origin and the item's path itself).
      expect(asked).toHaveLength(2);
      const target = await source.describe(NEXT, 0);
      if (target.kind !== "hlsMse") throw new Error("setup");
    });

    it("is off by default: with no option a look-ahead with the warm flag fetches nothing but the PlaybackInfo", async () => {
      const { source, asked } = warmRig({ warmNeighbourBytes: undefined });
      source.prepare(NEXT, 60_000, true);
      await flush();
      await flush();
      expect(asked).toEqual([]);
    });

    it("each fetch carries a signal, and a tune that does not use the target aborts it, the bytes in flight with it", async () => {
      const { source, signals } = warmRig({}, () => new Promise(() => {}));
      source.prepare(NEXT, 60_000, true);
      await flush();
      await flush();
      expect(signals).toHaveLength(1);
      expect(signals[0]?.aborted).toBe(false);
      await source.describe(ITEM, 0);
      expect(signals[0]?.aborted).toBe(true);
    });

    it("a release aborts it, and so does the target's own expiry", async () => {
      const a = warmRig({}, () => new Promise(() => {}));
      a.source.prepare(NEXT, 60_000, true);
      await flush();
      await flush();
      a.source.release();
      expect(a.signals[0]?.aborted).toBe(true);
      jest.useFakeTimers();
      try {
        const b = warmRig({}, () => new Promise(() => {}));
        b.source.prepare(NEXT, 1000, true);
        await jest.advanceTimersByTimeAsync(10);
        expect(b.signals[0]?.aborted).toBe(false);
        await jest.advanceTimersByTimeAsync(1000);
        expect(b.signals[0]?.aborted).toBe(true);
      } finally {
        jest.useRealTimers();
      }
    });

    it("a tune that uses the target ends the warm-up: what is still in flight is aborted", async () => {
      const { source, signals } = warmRig({}, () => new Promise(() => {}));
      source.prepare(NEXT, 60_000, true);
      await flush();
      await flush();
      await source.describe(NEXT, 0);
      expect(signals[0]?.aborted).toBe(true);
    });

    it("the first segment is skipped when the variant's BANDWIDTH times the TARGETDURATION does not fit what is left of the cap", async () => {
      const { source, asked } = warmRig({}, async (url) => {
        const path = new URL(url).pathname;
        if (path.endsWith("master.m3u8"))
          return ok(
            text("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=80000000\nmain.m3u8"),
          );
        if (path.endsWith("main.m3u8"))
          return ok(
            text(
              '#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXT-X-MAP:URI="-1.mp4"\n#EXTINF:6.0,\n0.mp4\n',
            ),
          );
        return ok(INIT);
      });
      source.prepare(NEXT, 60_000, true);
      await flush();
      await flush();
      // 80 Mbit/s over 6 s is 60 MB, over the 8 MiB cap: the init is kept, the segment is not fetched.
      expect(names(asked)).toEqual(["master.m3u8", "main.m3u8", "-1.mp4"]);
    });

    it("a segment that fits is fetched: 2 Mbit/s over 6 s is 1.5 MB", async () => {
      const { source, asked } = warmRig({}, async (url) => {
        const path = new URL(url).pathname;
        if (path.endsWith("master.m3u8")) return ok(text(MASTER_TEXT));
        if (path.endsWith("main.m3u8"))
          return ok(text("#EXT-X-TARGETDURATION:6\n" + MEDIA_TEXT));
        return ok(INIT);
      });
      source.prepare(NEXT, 60_000, true);
      await flush();
      await flush();
      expect(names(asked)).toEqual([
        "master.m3u8",
        "main.m3u8",
        "-1.mp4",
        "0.mp4",
      ]);
    });

    it("the playlists are read with their own, smaller limits (a master 64 KiB, a media playlist 1 MiB)", async () => {
      const limits: Array<number | undefined> = [];
      const { source } = warmRig({}, async (url) => {
        const path = new URL(url).pathname;
        if (path.endsWith("master.m3u8")) return ok(text(MASTER_TEXT));
        if (path.endsWith("main.m3u8")) return ok(text(MEDIA_TEXT));
        return ok(INIT);
      });
      const media = (source as unknown as { media: ServerMedia }).media;
      const real = media.authorizedBytes.bind(media);
      media.authorizedBytes = (s, u, o) => {
        limits.push(o.maxBytes);
        return real(s, u, o);
      };
      source.prepare(NEXT, 60_000, true);
      await flush();
      await flush();
      expect(limits.slice(0, 2)).toEqual([64 * 1024, 1024 * 1024]);
    });

    it("a request in flight when the target is dropped stops the PlaySession again once it settles (the server may have started the remux)", async () => {
      let release: () => void = () => {};
      const { source, stopped } = warmRig({}, (url) => {
        const path = new URL(url).pathname;
        if (path.endsWith("master.m3u8"))
          return Promise.resolve(ok(text(MASTER_TEXT)));
        if (path.endsWith("main.m3u8"))
          return Promise.resolve(ok(text(MEDIA_TEXT)));
        if (path.endsWith("-1.mp4")) return Promise.resolve(ok(INIT));
        // The first segment: the request is out and the viewer tunes elsewhere before it answers.
        return new Promise((resolve) => {
          release = () => resolve(ok(SEG));
        });
      });
      source.prepare(NEXT, 60_000, true);
      await flush();
      await flush();
      await flush();
      await source.describe(ITEM, 0);
      expect(stopped.filter((id) => id === "play-1")).toHaveLength(1);
      release();
      await flush();
      expect(stopped.filter((id) => id === "play-1")).toHaveLength(2);
    });

    it("a request in flight when a tune USES the target is not stopped as an orphan: its PlaySession is the stream's", async () => {
      let release: () => void = () => {};
      const { source, stopped } = warmRig({}, (url) => {
        if (new URL(url).pathname.endsWith("master.m3u8"))
          return new Promise((resolve) => {
            release = () => resolve(ok(text(MASTER_TEXT)));
          });
        return Promise.resolve(ok(SEG));
      });
      source.prepare(NEXT, 60_000, true);
      await flush();
      await flush();
      const target = await source.describe(NEXT, 0);
      expect(target.kind).toBe("hlsMse");
      release();
      await flush();
      expect(stopped).not.toContain("play-1");
    });

    it("no second stop when nothing was in flight at the drop", async () => {
      const { source, stopped } = warmRig();
      source.prepare(NEXT, 60_000, true);
      await flush();
      await flush();
      await source.describe(ITEM, 0);
      await flush();
      expect(stopped.filter((id) => id === "play-1")).toHaveLength(1);
    });

    it("a direct sign-in change (no sign-out between) ends the warm-up: nothing more is fetched with the old session", async () => {
      let held: Session = SESSION;
      let release: () => void = () => {};
      const { source, asked } = warmRig(
        {},
        () =>
          new Promise((resolve) => {
            release = () => resolve(ok(text(MASTER_TEXT)));
          }),
        undefined,
        () => held,
      );
      source.prepare(NEXT, 60_000, true);
      await flush();
      await flush();
      expect(asked).toHaveLength(1);
      held = sessionOf();
      release();
      await flush();
      await flush();
      expect(asked).toHaveLength(1);
    });

    it("the kept bytes do not outlive the first use: a stream's fetch asked long after the tune is a normal fetch", async () => {
      let now = 1_000_000;
      const { source, asked } = warmRig({ now: () => now });
      source.prepare(NEXT, 60_000, true);
      await flush();
      await flush();
      const warmed = asked.length;
      const target = await source.describe(NEXT, 0);
      if (target.kind !== "hlsMse") throw new Error("setup");
      now += 60_000;
      await target.fetch(asked[0], { headers: {}, playlist: true });
      expect(asked).toHaveLength(warmed + 1);
    });

    it("a URL the server would refuse (a dot segment) is not answered from the kept bytes either, though it normalises to a kept key", async () => {
      const { source, asked } = warmRig();
      source.prepare(NEXT, 60_000, true);
      await flush();
      await flush();
      const warmed = asked.length;
      const target = await source.describe(NEXT, 0);
      if (target.kind !== "hlsMse") throw new Error("setup");
      await target.fetch(`${ORIGIN}/Videos/${NEXT}/x/../0.mp4?runtimeTicks=0`, {
        headers: {},
      });
      expect(asked).toHaveLength(warmed + 1);
    });

    describe("the debug traces of a warm request (for reading a stick run)", () => {
      const spyLines = () => {
        const lines: string[] = [];
        const spy = jest
          .spyOn(console, "log")
          .mockImplementation((l: unknown) => {
            lines.push(String(l));
          });
        return { lines, restore: () => spy.mockRestore() };
      };
      const total =
        text(MASTER_TEXT).byteLength +
        text(MEDIA_TEXT).byteLength +
        INIT.byteLength +
        SEG.byteLength;

      it("says the bytes kept in all at each keep, and the targets", async () => {
        const { lines, restore } = spyLines();
        try {
          const { source } = warmRig();
          source.prepare(NEXT, 60_000, true);
          await flush();
          await flush();
        } finally {
          restore();
        }
        const keeps = lines.filter((l) => l.includes("warm:mem kind=keep"));
        expect(keeps).toHaveLength(4);
        expect(keeps[0]).toBe(
          `[sb-debug] warm:mem kind=keep n=${text(MASTER_TEXT).byteLength}`,
        );
        expect(keeps[3]).toBe(`[sb-debug] warm:mem kind=keep n=${total}`);
        expect(lines).toContain("[sb-debug] warm:targets kind=keep n=1");
      });

      it("says the bytes held at a drop, before they are cleared, and at a take", async () => {
        const dropped = spyLines();
        try {
          const { source } = warmRig();
          source.prepare(NEXT, 60_000, true);
          await flush();
          await flush();
          await source.describe(ITEM, 0);
        } finally {
          dropped.restore();
        }
        expect(dropped.lines).toContain(
          `[sb-debug] warm:mem kind=drop n=${total}`,
        );
        expect(dropped.lines).toContain(
          "[sb-debug] warm:targets kind=drop n=1",
        );
        const taken = spyLines();
        try {
          const { source } = warmRig();
          source.prepare(NEXT, 60_000, true);
          await flush();
          await flush();
          await source.describe(NEXT, 0);
        } finally {
          taken.restore();
        }
        expect(taken.lines).toContain(
          `[sb-debug] warm:mem kind=take n=${total}`,
        );
      });

      it("a drop of two targets in one call says the targets and the bytes of both, once (not the half-filtered list per target)", async () => {
        const { lines, restore } = spyLines();
        let one = 0;
        try {
          const { source } = warmRig();
          source.prepare(NEXT, 60_000, true);
          source.prepare("cccccccccccccccccccccccccccccccc", 60_000, true);
          for (let i = 0; i < 20; i++) await flush();
          one = lines.filter((l) => l.includes("warm:mem kind=keep")).length;
          source.release();
        } finally {
          restore();
        }
        // Two targets, each with its four pieces kept.
        expect(one).toBe(8);
        const drops = lines.filter((l) => l.includes("warm:mem kind=drop"));
        expect(drops).toEqual([`[sb-debug] warm:mem kind=drop n=${total * 2}`]);
        expect(lines).toContain("[sb-debug] warm:targets kind=drop n=2");
      });

      it("does not do the accounting at all outside a debug build (the sums are not evaluated before the gate)", async () => {
        const g = globalThis as unknown as { __DEV__: boolean };
        const was = g.__DEV__;
        const spy = jest.spyOn(
          ServerPlaybackSource.prototype as unknown as {
            keptBytes: () => number;
          },
          "keptBytes",
        );
        g.__DEV__ = false;
        try {
          const { source } = warmRig();
          source.prepare(NEXT, 60_000, true);
          for (let i = 0; i < 20; i++) await flush();
          await source.describe(ITEM, 0);
          expect(spy).not.toHaveBeenCalled();
        } finally {
          g.__DEV__ = was;
          spy.mockRestore();
        }
      });

      it("says nothing of memory when no warm-up ran (no flag)", async () => {
        const { lines, restore } = spyLines();
        try {
          const { source } = warmRig();
          source.prepare(NEXT, 60_000);
          await flush();
          await flush();
          await source.describe(ITEM, 0);
        } finally {
          restore();
        }
        expect(lines.some((l) => l.includes("warm:mem"))).toBe(false);
      });

      it("the lifetime timer's abort has its own word (expiry), not the drop's", async () => {
        const { lines, restore } = spyLines();
        try {
          const { source } = warmRig({}, () => new Promise(() => {}));
          source.prepare(NEXT, 40, true);
          await flush();
          await flush();
          await new Promise((resolve) => setTimeout(resolve, 80));
        } finally {
          restore();
        }
        expect(lines).toContain("[sb-debug] warm:abort kind=expiry n=1");
        expect(lines.some((l) => l.includes("warm:abort kind=drop"))).toBe(
          false,
        );
      });

      it("the pieces go out in order, each traced just before it is sent", async () => {
        const { lines, restore } = spyLines();
        try {
          const { source } = warmRig();
          source.prepare(NEXT, 60_000, true);
          await flush();
          await flush();
        } finally {
          restore();
        }
        const pieces = lines
          .filter((l) => l.includes("warm:piece"))
          .map((l) => l.replace("[sb-debug] warm:piece kind=", ""));
        expect(pieces).toEqual(["master", "media", "init", "segment"]);
      });

      const piecesOf = async (media: string, bandwidth: number) => {
        const { lines, restore } = spyLines();
        try {
          const { source } = warmRig({}, async (url) => {
            const path = new URL(url).pathname;
            if (path.endsWith("master.m3u8"))
              return ok(
                text(
                  `#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=${bandwidth}\nmain.m3u8`,
                ),
              );
            if (path.endsWith("main.m3u8")) return ok(text(media));
            return ok(INIT);
          });
          source.prepare(NEXT, 60_000, true);
          await flush();
          await flush();
        } finally {
          restore();
        }
        return lines
          .filter((l) => l.includes("warm:piece"))
          .map((l) => l.replace("[sb-debug] warm:piece kind=", ""));
      };

      it("a segment skipped for its size is not sent, so it is not traced either (the init still is)", async () => {
        expect(
          await piecesOf(
            '#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXT-X-MAP:URI="-1.mp4"\n#EXTINF:6.0,\n0.mp4\n',
            80_000_000,
          ),
        ).toEqual(["master", "media", "init"]);
      });

      it("when the init and the first segment are the same reference, both are skipped together for size, as before the trace", async () => {
        const same =
          '#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXT-X-MAP:URI="0.mp4"\n#EXTINF:6.0,\n0.mp4\n';
        expect(await piecesOf(same, 80_000_000)).toEqual(["master", "media"]);
        // Fitting, both go out, each named by what the reference is (the first segment's word).
        expect(await piecesOf(same, 2_000_000)).toEqual([
          "master",
          "media",
          "segment",
          "segment",
        ]);
      });

      it("a failure of the media playlist shows as the media piece followed by a failed settle", async () => {
        const { lines, restore } = spyLines();
        try {
          const { source } = warmRig({}, (url) =>
            Promise.resolve(
              new URL(url).pathname.endsWith("master.m3u8")
                ? ok(text(MASTER_TEXT))
                : failure({
                    kind: "ServerError",
                    causes: [],
                  } as MediaServerError),
            ),
          );
          source.prepare(NEXT, 60_000, true);
          await flush();
          await flush();
        } finally {
          restore();
        }
        const words = lines
          .filter((l) => /warm:(piece|settled)/.test(l))
          .map((l) => l.replace("[sb-debug] ", "").replace(/ n=\d+$/, ""));
        expect(words).toEqual([
          "warm:piece kind=master",
          "warm:settled kind=done",
          "warm:piece kind=media",
          "warm:settled kind=failed",
        ]);
      });

      it("a failed request settles as failed, a transport timeout as timeout, and a throw as threw", async () => {
        const run = async (answer: () => Promise<never>) => {
          const { lines, restore } = spyLines();
          try {
            const { source } = warmRig({}, answer as never);
            source.prepare(NEXT, 60_000, true);
            await flush();
            await flush();
          } finally {
            restore();
          }
          return lines.filter((l) => l.includes("warm:settled"));
        };
        const failed = await run(
          () =>
            Promise.resolve(
              failure({ kind: "ServerError", causes: [] } as MediaServerError),
            ) as never,
        );
        expect(failed[0]).toMatch(/warm:settled kind=failed n=\d+$/);
        const timedOut = await run(
          () =>
            Promise.resolve(
              failure({ kind: "Timeout", causes: [] } as MediaServerError),
            ) as never,
        );
        expect(timedOut[0]).toMatch(/warm:settled kind=timeout n=\d+$/);
        const threw = await run(() => Promise.reject(new Error("synthetic")));
        expect(threw[0]).toMatch(/warm:settled kind=threw n=\d+$/);
      });
    });

    describe("a warm request is also cut at the look-ahead's own limit, and at a direct sign-in change it runs only to the lifetime", () => {
      afterEach(() => {
        jest.useRealTimers();
      });

      it("a warm request still in flight when the 10 s limit fires has its signal aborted", async () => {
        jest.useFakeTimers();
        const { source, signals } = warmRig({}, () => new Promise(() => {}));
        source.prepare(NEXT, 60_000, true);
        await jest.advanceTimersByTimeAsync(50);
        expect(signals).toHaveLength(1);
        expect(signals[0]?.aborted).toBe(false);
        await jest.advanceTimersByTimeAsync(PREPARE_LIMIT_MS + 10);
        expect(signals[0]?.aborted).toBe(true);
      });

      it("after a direct sign-in change (no release, no tune) the old request is cut by the target's lifetime, not left running", async () => {
        jest.useFakeTimers();
        let held: Session = SESSION;
        const { source, signals } = warmRig(
          {},
          () => new Promise(() => {}),
          undefined,
          () => held,
        );
        source.prepare(NEXT, 20_000, true);
        await jest.advanceTimersByTimeAsync(50);
        held = sessionOf();
        await jest.advanceTimersByTimeAsync(5_000);
        // Nothing dropped it yet: a request already sent runs on (the next one is never made).
        expect(signals[0]?.aborted).toBe(false);
        await jest.advanceTimersByTimeAsync(20_000);
        expect(signals[0]?.aborted).toBe(true);
      });
    });

    it("the switch (warmNeighbourBytes false) fetches nothing", async () => {
      const { source, asked } = warmRig({ warmNeighbourBytes: false });
      source.prepare(NEXT, 60_000, true);
      await flush();
      await flush();
      expect(asked).toEqual([]);
    });

    it("holds no session, and prints only fixed words and whole numbers", async () => {
      const lines: string[] = [];
      const spy = jest
        .spyOn(console, "log")
        .mockImplementation((l: unknown) => {
          lines.push(String(l));
        });
      try {
        const { source } = warmRig();
        source.prepare(NEXT, 60_000, true);
        await flush();
        await flush();
        expect(Object.values(source)).not.toContain(SESSION);
        const target = await source.describe(NEXT, 0);
        if (target.kind !== "hlsMse") throw new Error("setup");
        await target.fetch(`${ORIGIN}/Videos/${NEXT}/master.m3u8`, {
          headers: {},
          playlist: true,
        });
      } finally {
        spy.mockRestore();
      }
      for (const line of lines.filter((l) => l.includes("warm"))) {
        expect(line).toMatch(/^\[sb-debug\] [a-z:]+ kind=[a-z]+( n=\d+)?$/);
      }
    });
  });

  it("by default a server that cannot copy the video still gets a transcode", async () => {
    const { target, requests } = await describeWith([
      copyable("src00001", false),
    ]);
    expect(requests).toEqual([{ forceTranscode: false }]);
    expect(copyParam(target.playlistUrl)).toBe("false");
    expect(target.route).toBe("transcode");
  });

  it("with the ladder off (the app's one switch, FORCE_TRANSCODE) every tune is a transcode", async () => {
    const { target, requests } = await describeWith(
      [copyable("src00001", true)],
      { ladder: false },
    );
    expect(requests).toEqual([{ forceTranscode: true }]);
    expect(copyParam(target.playlistUrl)).toBe("false");
    expect(target.report?.playMethod).toBe("Transcode");
    expect(target.route).toBe("transcode");
  });

  it("the copy and the transcode URLs differ only in AllowVideoStreamCopy", async () => {
    const sources = [copyable("src00001", true)];
    const copy = (await describeWith(sources)).target.playlistUrl;
    const forced = (await describeWith(sources, {}, { forceTranscode: true }))
      .target.playlistUrl;
    const [a, b] = [query(copy), query(forced)];
    expect(a.get("AllowVideoStreamCopy")).toBe("true");
    expect(b.get("AllowVideoStreamCopy")).toBe("false");
    a.delete("AllowVideoStreamCopy");
    b.delete("AllowVideoStreamCopy");
    expect([...a]).toEqual([...b]);
    expect(copy.split("?")[0]).toBe(forced.split("?")[0]);
  });

  it("with the ladder on and a server that can copy the video, all three say stream", async () => {
    const { target, requests, source } = await describeWith(
      [copyable("src00001", true)],
      { ladder: true },
    );
    expect(requests).toEqual([{ forceTranscode: false }]);
    expect(copyParam(target.playlistUrl)).toBe("true");
    expect(target.report?.playMethod).toBe("DirectStream");
    expect(target.route).toBe("stream");
    // A copy carries the version it plays, for the fallback to ask for the same one.
    expect(target.route === "stream" && target.pin).toBe("src00001");
    expect(source.tracks?.playing()?.transcoding).toBe(false);
  });

  it("with the ladder on and a server that cannot copy it, all three say transcode", async () => {
    const { target, source } = await describeWith(
      [copyable("src00001", false)],
      { ladder: true },
    );
    expect(copyParam(target.playlistUrl)).toBe("false");
    expect(target.report?.playMethod).toBe("Transcode");
    expect(target.route).toBe("transcode");
    expect(source.tracks?.playing()?.transcoding).toBe(true);
  });

  it("the fallback describe re-asks forced, with the same version pinned, whatever the ladder says", async () => {
    const sources = [copyable("src00001", true), copyable("src00002", true)];
    const { target, requests } = await describeWith(
      sources,
      { ladder: true },
      { forceTranscode: true, sourceId: "src00002" },
    );
    expect(requests).toEqual([{ forceTranscode: true }]);
    expect(copyParam(target.playlistUrl)).toBe("false");
    expect(target.route).toBe("transcode");
    expect(target.report?.sourceId.value).toBe("src00002");
    expect(target.report?.playMethod).toBe("Transcode");
  });

  it("the fallback stops the abandoned encode before it asks for the new one", async () => {
    const events: string[] = [];
    const { media } = stubMedia({
      playbackInfo: (_s, item) => {
        events.push("info");
        return Promise.resolve(
          ok(
            playbackInfo(
              item,
              playSessionId(`play-${events.length}`),
              [copyable("src00001", true)],
              new HlsUrls(ADDRESS, item, null),
            ),
          ),
        );
      },
      stopEncoding: () => {
        events.push("stop");
        return Promise.resolve(ok(undefined));
      },
    });
    const source = new ServerPlaybackSource(media, () => SESSION, {
      ladder: true,
    });
    await source.describe(ITEM, 0);
    // The screen does not wait for anything between the failure and the fallback's describe.
    await source.describe(ITEM, 0, {
      forceTranscode: true,
      sourceId: "src00001",
    });
    expect(events).toEqual(["info", "stop", "info"]);
  });

  it("a pinned version the item no longer offers is the usual choice, not an error", async () => {
    const { target } = await describeWith(
      [copyable("src00001", true)],
      { ladder: true },
      { sourceId: "gone0001" },
    );
    expect(target.report?.sourceId.value).toBe("src00001");
  });

  it("the route that ran is traced, and the old would-be trace is gone", async () => {
    const lines: string[] = [];
    const spy = jest
      .spyOn(console, "log")
      .mockImplementation((line: unknown) => {
        lines.push(String(line));
      });
    try {
      await describeWith([copyable("src00001", true)], { ladder: true });
    } finally {
      spy.mockRestore();
    }
    const routes = lines.filter((l) => l.includes("play:route"));
    expect(routes).toEqual(["[sb-debug] play:route kind=stream"]);
  });
});

describe("the limits trace", () => {
  it("says the six limits of the stream it asked for, as whole numbers, at each describe, and no url", async () => {
    const lines: string[] = [];
    const spy = jest
      .spyOn(console, "log")
      .mockImplementation((line: unknown) => {
        lines.push(String(line));
      });
    try {
      const { media } = stubMedia();
      await new ServerPlaybackSource(media, () => SESSION).describe(ITEM, 0);
    } finally {
      spy.mockRestore();
    }
    const limits = lines.filter((l) => l.includes("play:limits"));
    expect(limits).toHaveLength(6);
    expect(limits[0]).toMatch(
      /^\[sb-debug\] play:limits kind=maxbitrate n=\d+$/,
    );
    expect(limits.join("\n")).toMatch(/kind=videobitrate n=\d+/);
    expect(limits.join("\n")).toMatch(/kind=width n=\d+/);
    expect(limits.join("\n")).toMatch(/kind=height n=\d+/);
    expect(limits.join("\n")).toMatch(/kind=level n=\d+/);
    expect(limits.join("\n")).toMatch(/kind=bitdepth n=\d+/);
    expect(limits.join("\n")).not.toMatch(
      /http|media\.example|play-|api_key|synthetic-token/,
    );
  });
});

describe("ServerPlaybackSource.describe", () => {
  it("asks for the item and points the player at its master playlist on the session's origin, with no header", async () => {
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

  it("sends the device's probed capabilities, or the conservative table without a probe", async () => {
    const probed = deviceCapabilities(
      new Set([Codecs.MP4, Codecs.TS]),
      [
        videoCodecSupport(
          Codecs.H264,
          new Set([Codecs.MAIN, Codecs.HIGH]),
          42,
          1920,
          1080,
          8,
          new Set<string>(),
        ),
      ],
      new Set([Codecs.AAC, Codecs.AC3]),
      new Set<string>(),
      6,
      10_000_000,
    );
    const sent: DeviceCapabilities[] = [];
    const { media } = stubMedia();
    const recording: ServerMedia = {
      ...media,
      playbackInfo: (session, item, request) => {
        sent.push(request.capabilities);
        return media.playbackInfo(session, item, request);
      },
    };
    const target = await new ServerPlaybackSource(recording, () => SESSION, {
      capabilities: () => Promise.resolve(probed),
    }).describe(ITEM, 0);
    await new ServerPlaybackSource(recording, () => SESSION).describe(ITEM, 0);

    expect(sent).toEqual([probed, FALLBACK_CAPABILITIES]);
    if (target.kind !== "hlsMse") throw new Error("setup");
    // The stream URL is built from the same capabilities (the table's own is 2 channels).
    expect(query(target.playlistUrl).get("MaxAudioChannels")).toBe("6");
  });

  it("shows the source's default subtitle when it is a separate text track, and nothing otherwise", async () => {
    const separate = mediaStreamInfo(
      3,
      "SUBTITLE",
      "subrip",
      "eng",
      null,
      null,
      null,
      true,
      true,
      false,
      "SEPARATE",
    );
    const embedded = mediaStreamInfo(
      4,
      "SUBTITLE",
      "subrip",
      "eng",
      null,
      null,
      null,
      false,
      false,
      false,
      "IN_STREAM",
    );
    const picture = mediaStreamInfo(
      5,
      "SUBTITLE",
      "pgssub",
      "eng",
      null,
      null,
      null,
      false,
      false,
      false,
      "BURNED_IN",
    );
    const describeWith = async (defaultIndex: number | null) => {
      const source = mediaSource(
        mediaSourceId("src00001"),
        null,
        "mkv",
        null,
        false,
        false,
        true,
        [separate, embedded, picture],
        null,
        defaultIndex,
      );
      const { media } = stubMedia({
        playbackInfo: (_s, item) =>
          Promise.resolve(
            ok(
              playbackInfo(
                item,
                playSessionId("play-1"),
                [source],
                new HlsUrls(ADDRESS, item, null),
              ),
            ),
          ),
      });
      const target = await new ServerPlaybackSource(
        media,
        () => SESSION,
      ).describe(ITEM, 0);
      if (target.kind !== "hlsMse") throw new Error("setup");
      return target.subtitle;
    };

    expect(await describeWith(3)).toEqual({
      url: `${ORIGIN}/Videos/${ITEM}/src00001/Subtitles/3/0/Stream.vtt`,
      // The server's code, folded to its canonical form (LanguageCodes): "eng" is "en".
      language: "en",
    });
    expect(await describeWith(4)).toBeUndefined();
    expect(await describeWith(5)).toBeUndefined();
    expect(await describeWith(null)).toBeUndefined();
  });

  it("never asks the player to start before the item's beginning", async () => {
    const { media } = stubMedia();
    const target = await new ServerPlaybackSource(
      media,
      () => SESSION,
    ).describe(ITEM, -5);
    if (target.kind !== "hlsMse") throw new Error("setup");
    expect(target.startOffsetMs).toBe(0);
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

  it("stops the finished stream's transcode once when a describe ends early on an item id that is not one, and nothing more on release", async () => {
    const { media, stopped } = stubMedia();
    const source = new ServerPlaybackSource(media, () => SESSION);
    await source.describe(ITEM, 0);
    expect(await source.describe("not an id!", 0)).toEqual(NONE);
    expect(stopped).toEqual(["play-1"]);
    source.release();
    expect(stopped).toEqual(["play-1"]);
  });

  it("sends no stop for the finished stream once signed out, when a describe ends early on no session, and nothing on release", async () => {
    const { media, stopped } = stubMedia();
    let held: Session | null = SESSION;
    const source = new ServerPlaybackSource(media, () => held);
    expect((await source.describe(ITEM, 0)).kind).toBe("hlsMse");
    held = null;
    expect(await source.describe(ITEM, 0)).toEqual({
      kind: "none",
      reason: "noSession",
    });
    expect(stopped).toEqual([]);
    // Signed in again as the same session: the slot was cleared by the early return, so release has nothing to stop.
    held = SESSION;
    source.release();
    expect(stopped).toEqual([]);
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

// A describe is slow (capabilities, then the playback request), so a newer one, or a release, can come while it is in
// flight (#168): the source keeps one slot for the last transcode, so it must stop each overtaken describe's own.
function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** A media whose playback requests answer only when the test lets them, in the order they were made (play-1, play-2...). */
function gatedMedia(withPlaySession = true, over: Partial<ServerMedia> = {}) {
  const gates: (() => void)[] = [];
  let n = 0;
  const stub = stubMedia({
    ...over,
    playbackInfo: (_session, item) => {
      const play = withPlaySession ? playSessionId(`play-${++n}`) : null;
      return new Promise((resolve) => {
        gates.push(() =>
          resolve(
            ok(
              playbackInfo(
                item,
                play,
                [SOURCE],
                new HlsUrls(ADDRESS, item, null),
              ),
            ),
          ),
        );
      });
    },
  });
  return { ...stub, gates };
}

describe("ServerPlaybackSource overlapping describes", () => {
  it("stops the transcode of a describe a newer one overtook (it lands first) and keeps the newer", async () => {
    const { media, stopped, gates } = gatedMedia();
    const source = new ServerPlaybackSource(media, () => SESSION);
    const older = source.describe(ITEM, 0);
    await settle();
    expect(gates).toHaveLength(1);
    const newer = source.describe(ITEM, 0);
    await settle();
    expect(gates).toHaveLength(2);
    gates[0]();
    gates[1]();
    const [first, second] = await Promise.all([older, newer]);
    expect(first).toEqual(NONE);
    expect(second.kind).toBe("hlsMse");
    expect(stopped).toEqual(["play-1"]);
    source.release();
    expect(stopped).toEqual(["play-1", "play-2"]);
  });

  it("does the same when the newer one lands first", async () => {
    const { media, stopped, gates } = gatedMedia();
    const source = new ServerPlaybackSource(media, () => SESSION);
    const older = source.describe(ITEM, 0);
    await settle();
    expect(gates).toHaveLength(1);
    const newer = source.describe(ITEM, 0);
    await settle();
    expect(gates).toHaveLength(2);
    gates[1]();
    const second = await newer;
    expect(second.kind).toBe("hlsMse");
    expect(stopped).toEqual([]);
    gates[0]();
    expect(await older).toEqual(NONE);
    expect(stopped).toEqual(["play-1"]);
    source.release();
    expect(stopped).toEqual(["play-1", "play-2"]);
  });

  it("stops a describe's transcode when it lands after a release, and leaves nothing to stop later", async () => {
    const { media, stopped, gates } = gatedMedia();
    const source = new ServerPlaybackSource(media, () => SESSION);
    const inFlight = source.describe(ITEM, 0);
    await settle();
    source.release();
    gates[0]();
    expect(await inFlight).toEqual(NONE);
    expect(stopped).toEqual(["play-1"]);
    source.release();
    expect(stopped).toEqual(["play-1"]);
  });

  it("stops a released describe's transcode when a newer describe lands before it, and keeps the newer", async () => {
    const { media, stopped, gates } = gatedMedia();
    const source = new ServerPlaybackSource(media, () => SESSION);
    const released = source.describe(ITEM, 0);
    await settle();
    source.release();
    const newer = source.describe(ITEM, 0);
    await settle();
    gates[1]();
    expect((await newer).kind).toBe("hlsMse");
    expect(stopped).toEqual([]);
    gates[0]();
    expect(await released).toEqual(NONE);
    expect(stopped).toEqual(["play-1"]);
    source.release();
    expect(stopped).toEqual(["play-1", "play-2"]);
  });

  it("is overtaken by a describe that ends early too (an item id that is not one)", async () => {
    const { media, stopped, gates } = gatedMedia();
    const source = new ServerPlaybackSource(media, () => SESSION);
    const inFlight = source.describe(ITEM, 0);
    await settle();
    expect(await source.describe("not an id!", 0)).toEqual(NONE);
    gates[0]();
    expect(await inFlight).toEqual(NONE);
    expect(stopped).toEqual(["play-1"]);
    source.release();
    expect(stopped).toEqual(["play-1"]);
  });

  it("sends no stop for an overtaken describe whose answer has no play session", async () => {
    // Records every stop request before looking at it, so a stop sent with a null id is seen, not thrown away.
    const requests: unknown[] = [];
    const { media, gates } = gatedMedia(false, {
      stopEncoding: (_session, play) => {
        requests.push(play);
        return Promise.resolve(ok(undefined));
      },
    });
    const source = new ServerPlaybackSource(media, () => SESSION);
    const inFlight = source.describe(ITEM, 0);
    await settle();
    source.release();
    gates[0]();
    expect(await inFlight).toEqual(NONE);
    expect(requests).toEqual([]);
  });

  it("sends no playback request for a describe released before the request was made", async () => {
    const { media, asked } = stubMedia();
    let capabilities: () => void = () => undefined;
    const answer = new Promise<DeviceCapabilities>((resolve) => {
      capabilities = () => resolve(FALLBACK_CAPABILITIES);
    });
    const source = new ServerPlaybackSource(media, () => SESSION, {
      capabilities: () => answer,
    });
    const released = source.describe(ITEM, 0);
    source.release();
    capabilities();
    expect(await released).toEqual(NONE);
    expect(asked).toEqual([]);
  });

  it("sends no playback request for a describe a newer one overtook before the request was made", async () => {
    const { media, asked } = stubMedia();
    let capabilities: () => void = () => undefined;
    const answer = new Promise<DeviceCapabilities>((resolve) => {
      capabilities = () => resolve(FALLBACK_CAPABILITIES);
    });
    const source = new ServerPlaybackSource(media, () => SESSION, {
      capabilities: () => answer,
    });
    const older = source.describe(ITEM, 0);
    const newer = source.describe(ITEM, 0);
    capabilities();
    expect(await older).toEqual(NONE);
    expect((await newer).kind).toBe("hlsMse");
    expect(asked).toEqual([ITEM]);
  });

  it("does not ask the server to stop an overtaken transcode once the session is no longer the signed-in one", async () => {
    const { media, stopped, gates } = gatedMedia();
    let held: Session | null = SESSION;
    const source = new ServerPlaybackSource(media, () => held);
    const inFlight = source.describe(ITEM, 0);
    await settle();
    source.release();
    held = null;
    gates[0]();
    expect(await inFlight).toEqual({ kind: "none", reason: "noSession" });
    expect(stopped).toEqual([]);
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
    expect(target).toEqual({ kind: "none", reason: "refused" });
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

// A 403 on the media path (Fire: HTTP 401 or 403 on a media load ends the tune as SessionExpired, ADR-0016 §4). A 401 is a dead
// token on a call that sent one, and signs out at once. A 403 can also be a refusal of THIS item (a rating limit, no right to
// play or transcode) on a good session, so it is confirmed first with one cheap token call, the library listing: signed out
// only when that call is refused too (401 or 403). Anything else, an answer or no answer, leaves the session alone.
describe("a 403 on the media path", () => {
  const refused = (kind: MediaServerError["kind"]) =>
    failure({ kind, causes: [] } as MediaServerError);
  const listed = () => ok([] as never);
  const forbiddenBytes = () => Promise.resolve(refused("HttpForbidden"));
  /** A media whose bytes are 403 and whose confirming listing answers `answer`; `checks` counts the listings. */
  function forbidden(
    answer: () => Promise<unknown>,
    over: Partial<ServerMedia> = {},
  ) {
    const checks: Session[] = [];
    const media = {
      ...stubMedia({ authorizedBytes: forbiddenBytes, ...over }).media,
      libraries: (session: Session) => {
        checks.push(session);
        return answer();
      },
    } as unknown as ServerMedia;
    return { media, checks };
  }
  it("signs out, once, when the library listing is refused too (a dead or blocked session)", async () => {
    for (const kind of [
      "SessionExpired",
      "HttpForbidden",
      "HttpUnauthorized",
    ] as const) {
      let signedOut = 0;
      const { media, checks } = forbidden(() => Promise.resolve(refused(kind)));
      const fetchIt = await fetcherOf(media, () => SESSION, {
        onSessionExpired: () => signedOut++,
      });
      const first = await fetchIt(`${ORIGIN}/a`, { headers: {} });
      await fetchIt(`${ORIGIN}/b`, { headers: {} });
      await settle();
      expect(first).toMatchObject({ ok: false, status: 403 });
      expect(checks.length).toBeGreaterThan(0);
      expect(signedOut).toBe(1);
    }
  });

  it("does NOT sign out when the listing works: a 403 for this item on a good session (a rating limit, no right to play)", async () => {
    let signedOut = 0;
    const { media, checks } = forbidden(() => Promise.resolve(listed()));
    const fetchIt = await fetcherOf(media, () => SESSION, {
      onSessionExpired: () => signedOut++,
    });
    await fetchIt(`${ORIGIN}/a`, { headers: {} });
    await settle();
    expect(checks).toHaveLength(1);
    expect(signedOut).toBe(0);
  });

  it("does NOT sign out when the listing gets no answer, or a server error, or when there is no listing to ask", async () => {
    for (const answer of [
      () => Promise.resolve(refused("Timeout")),
      () => Promise.resolve(refused("ServerError")),
      () => Promise.reject(new Error("boom")),
    ]) {
      let signedOut = 0;
      const { media } = forbidden(answer);
      const fetchIt = await fetcherOf(media, () => SESSION, {
        onSessionExpired: () => signedOut++,
      });
      await fetchIt(`${ORIGIN}/a`, { headers: {} });
      await settle();
      expect(signedOut).toBe(0);
    }
    let signedOut = 0;
    const fetchIt = await fetcherOf(
      stubMedia({ authorizedBytes: forbiddenBytes }).media,
      () => SESSION,
      { onSessionExpired: () => signedOut++ },
    );
    await fetchIt(`${ORIGIN}/a`, { headers: {} });
    await settle();
    expect(signedOut).toBe(0);
  });

  it("a burst of 403s asks the listing once while it is pending", async () => {
    let release!: (v: unknown) => void;
    const { media, checks } = forbidden(
      () => new Promise((resolve) => (release = resolve)),
    );
    const fetchIt = await fetcherOf(media, () => SESSION, {
      onSessionExpired: () => undefined,
    });
    await Promise.all(
      [1, 2, 3, 4].map((n) => fetchIt(`${ORIGIN}/${n}`, { headers: {} })),
    );
    expect(checks).toHaveLength(1);
    release(listed());
    await settle();
  });

  it("does not sign out a session that is no longer the held one when the listing comes back", async () => {
    let held: Session | null = SESSION;
    let release!: (v: unknown) => void;
    let signedOut = 0;
    const { media } = forbidden(
      () => new Promise((resolve) => (release = resolve)),
    );
    const fetchIt = await fetcherOf(media, () => held, {
      onSessionExpired: () => signedOut++,
    });
    await fetchIt(`${ORIGIN}/a`, { headers: {} });
    held = null;
    release(refused("SessionExpired"));
    await settle();
    expect(signedOut).toBe(0);
  });

  it("a 403 while asking for the stream is confirmed the same way, and gives nothing to play", async () => {
    let signedOut = 0;
    const { media } = forbidden(
      () => Promise.resolve(refused("SessionExpired")),
      {
        playbackInfo: () => Promise.resolve(refused("HttpForbidden")),
      },
    );
    const target = await new ServerPlaybackSource(media, () => SESSION, {
      onSessionExpired: () => signedOut++,
    }).describe(ITEM, 0);
    await settle();
    expect(target).toEqual({ kind: "none", reason: "refused" });
    expect(signedOut).toBe(1);

    let kept = 0;
    const good = forbidden(() => Promise.resolve(listed()), {
      playbackInfo: () => Promise.resolve(refused("HttpForbidden")),
    });
    const source = new ServerPlaybackSource(good.media, () => SESSION, {
      onSessionExpired: () => kept++,
    });
    // A good session: the 403 is the item's own, a dead tune, and a second one within the trust window asks nothing.
    for (let i = 0; i < 2; i++) {
      expect(await source.describe(ITEM, 0)).toEqual({
        kind: "none",
        reason: "noStream",
      });
    }
    expect(good.checks).toHaveLength(1);
    expect(kept).toBe(0);

    // A check with no answer keeps the card: the session may be the thing refused.
    const unknown = forbidden(() => Promise.resolve(refused("Timeout")), {
      playbackInfo: () => Promise.resolve(refused("HttpForbidden")),
    });
    expect(
      await new ServerPlaybackSource(unknown.media, () => SESSION).describe(
        ITEM,
        0,
      ),
    ).toEqual({ kind: "none", reason: "refused" });
  });

  it("a slow session check is given up before the screen's deadline, counting a slow PlaybackInfo, and still signs out when it lands", async () => {
    jest.useFakeTimers();
    try {
      let answer: (value: unknown) => void = () => undefined;
      let signedOut = 0;
      const { media } = forbidden(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
        {
          // The server takes most of the deadline to refuse the item.
          playbackInfo: () =>
            new Promise((resolve) => {
              setTimeout(() => resolve(refused("HttpForbidden")), 12_000);
            }),
        },
      );
      let target: unknown = null;
      void new ServerPlaybackSource(media, () => SESSION, {
        onSessionExpired: () => signedOut++,
      })
        .describe(ITEM, 0)
        .then((found) => {
          target = found;
        });
      await jest.advanceTimersByTimeAsync(DESCRIBE_TIMEOUT_MS - 1_000);
      expect(target).toEqual({ kind: "none", reason: "refused" });
      answer(refused("SessionExpired"));
      await jest.advanceTimersByTimeAsync(0);
      expect(signedOut).toBe(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it("two 403s asked at once share one confirming call", async () => {
    const { media, checks } = forbidden(() => Promise.resolve(listed()), {
      playbackInfo: () => Promise.resolve(refused("HttpForbidden")),
    });
    const source = new ServerPlaybackSource(media, () => SESSION);
    const both = await Promise.all([
      source.describe(ITEM, 0),
      source.describe(ITEM, 0),
    ]);
    expect(both).toEqual([
      { kind: "none", reason: "noStream" },
      { kind: "none", reason: "noStream" },
    ]);
    expect(checks).toHaveLength(1);
  });

  it("a 401 still signs out at once, without asking the listing", async () => {
    let signedOut = 0;
    const checks: Session[] = [];
    const media = {
      ...stubMedia({
        authorizedBytes: () => Promise.resolve(refused("SessionExpired")),
      }).media,
      libraries: (s: Session) => {
        checks.push(s);
        return Promise.resolve(listed());
      },
    } as unknown as ServerMedia;
    const fetchIt = await fetcherOf(media, () => SESSION, {
      onSessionExpired: () => signedOut++,
    });
    await fetchIt(`${ORIGIN}/a`, { headers: {} });
    expect(signedOut).toBe(1);
    expect(checks).toHaveLength(0);
  });

  it("prints no url or token while it checks", async () => {
    const lines: string[] = [];
    const spy = jest
      .spyOn(console, "log")
      .mockImplementation((line: unknown) => {
        lines.push(String(line));
      });
    try {
      const { media } = forbidden(() =>
        Promise.resolve(refused("SessionExpired")),
      );
      const fetchIt = await fetcherOf(media, () => SESSION, {
        onSessionExpired: () => undefined,
      });
      await fetchIt(`${ORIGIN}/a?api_key=SECRET`, { headers: {} });
      await settle();
    } finally {
      spy.mockRestore();
    }
    // The sink really is what `trace` writes to: the verdict line is in it, so the absence below means something.
    expect(lines).toContain("[sb-debug] play:sessioncheck kind=expired");
    expect(lines.join("\n")).not.toMatch(
      /SECRET|api_key|media\.example|synthetic-token/,
    );
  });
});

describe("the confirm of a 403, bounded and kept to the held session", () => {
  const refused = (kind: MediaServerError["kind"]) =>
    failure({ kind, causes: [] } as MediaServerError);
  const forbiddenBytes = () => Promise.resolve(refused("HttpForbidden"));
  function withListing(answer: () => Promise<unknown>) {
    const checks: Session[] = [];
    const media = {
      ...stubMedia({ authorizedBytes: forbiddenBytes }).media,
      libraries: (session: Session) => {
        checks.push(session);
        return answer();
      },
    } as unknown as ServerMedia;
    return { media, checks };
  }

  afterEach(() => jest.useRealTimers());

  it("a listing that never settles counts as unknown after a bound, and the next 403 can ask again", async () => {
    jest.useFakeTimers({ now: 1_000_000 });
    let signedOut = 0;
    const { media, checks } = withListing(() => new Promise(() => undefined));
    const fetchIt = await fetcherOf(media, () => SESSION, {
      onSessionExpired: () => signedOut++,
    });
    await fetchIt(`${ORIGIN}/a`, { headers: {} });
    await fetchIt(`${ORIGIN}/b`, { headers: {} });
    expect(checks).toHaveLength(1);
    await jest.advanceTimersByTimeAsync(CONFIRM_LIMIT_MS);
    expect(signedOut).toBe(0);
    await fetchIt(`${ORIGIN}/c`, { headers: {} });
    expect(checks).toHaveLength(2);
  });

  it("does not ask at all for a session that is no longer the held one", async () => {
    const late = withListing(() => Promise.resolve(ok([] as never)));
    let current: Session | null = SESSION;
    const lateFetch = await fetcherOf(
      {
        ...late.media,
        // The answer of a request that was sent before the sign-out: the session is gone by the time it lands.
        authorizedBytes: async () => {
          current = null;
          return refused("HttpForbidden");
        },
      } as ServerMedia,
      () => current,
      { onSessionExpired: () => undefined },
    );
    await lateFetch(`${ORIGIN}/a`, { headers: {} });
    expect(late.checks).toHaveLength(0);
  });

  it("an answer that comes after the bound signs nobody out", async () => {
    jest.useFakeTimers({ now: 2_000_000 });
    let answer!: (v: unknown) => void;
    let signedOut = 0;
    const { media } = withListing(
      () => new Promise((resolve) => (answer = resolve)),
    );
    const fetchIt = await fetcherOf(media, () => SESSION, {
      onSessionExpired: () => signedOut++,
    });
    await fetchIt(`${ORIGIN}/a`, { headers: {} });
    await jest.advanceTimersByTimeAsync(CONFIRM_LIMIT_MS);
    answer(refused("SessionExpired"));
    await jest.advanceTimersByTimeAsync(1);
    expect(signedOut).toBe(0);
  });

  it("a release ends a pending confirm: its timer is cleared and a late refusal signs nobody out", async () => {
    jest.useFakeTimers({ now: 3_000_000 });
    let answer!: (v: unknown) => void;
    let signedOut = 0;
    const { media, checks } = withListing(
      () => new Promise((resolve) => (answer = resolve)),
    );
    const source = new ServerPlaybackSource(media, () => SESSION, {
      onSessionExpired: () => signedOut++,
    });
    const target = await source.describe(ITEM, 0);
    if (target.kind !== "hlsMse") throw new Error("setup");
    await target.fetch(`${ORIGIN}/a`, { headers: {} });
    expect(checks).toHaveLength(1);
    expect(jest.getTimerCount()).toBeGreaterThan(0);
    source.release();
    expect(jest.getTimerCount()).toBe(0);
    answer(refused("SessionExpired"));
    await jest.advanceTimersByTimeAsync(1);
    expect(signedOut).toBe(0);
  });

  it("a valid answer is remembered for a while: a later 403 does not ask again until it has passed", async () => {
    jest.useFakeTimers({ now: 5_000_000 });
    const { media, checks } = withListing(() =>
      Promise.resolve(ok([] as never)),
    );
    const fetchIt = await fetcherOf(media, () => SESSION, {
      onSessionExpired: () => undefined,
    });
    await fetchIt(`${ORIGIN}/a`, { headers: {} });
    await jest.advanceTimersByTimeAsync(1);
    expect(checks).toHaveLength(1);
    await fetchIt(`${ORIGIN}/b`, { headers: {} });
    expect(checks).toHaveLength(1);
    await jest.advanceTimersByTimeAsync(VALID_FOR_MS);
    await fetchIt(`${ORIGIN}/c`, { headers: {} });
    expect(checks).toHaveLength(2);
  });

  it("a clock that steps back does not stretch the cache: the verdict is stale when the clock is before it was given", async () => {
    let now = 100_000;
    const { media, checks } = withListing(() =>
      Promise.resolve(ok([] as never)),
    );
    const fetchIt = await fetcherOf(media, () => SESSION, {
      onSessionExpired: () => undefined,
      now: () => now,
    });
    await fetchIt(`${ORIGIN}/a`, { headers: {} });
    await settle();
    expect(checks).toHaveLength(1);
    now += VALID_FOR_MS - 1;
    await fetchIt(`${ORIGIN}/b`, { headers: {} });
    expect(checks).toHaveLength(1);
    now = 50_000; // stepped back (a clock set after boot)
    await fetchIt(`${ORIGIN}/c`, { headers: {} });
    await settle();
    expect(checks).toHaveLength(2);
  });

  it("a 401 seen from a session that is no longer the held one still clears the remembered verdict", async () => {
    let now = 10_000;
    let held: Session | null = SESSION;
    let step: "403" | "401" = "403";
    const checks: Session[] = [];
    const media = {
      ...stubMedia({
        authorizedBytes: () => {
          if (step === "401") held = null; // the sign-out happens while this request is in flight
          return Promise.resolve(
            failure({
              kind: step === "403" ? "HttpForbidden" : "SessionExpired",
              causes: [],
            } as MediaServerError),
          );
        },
      }).media,
      libraries: (s: Session) => {
        checks.push(s);
        return Promise.resolve(ok([] as never));
      },
    } as unknown as ServerMedia;
    let signedOut = 0;
    const fetchIt = await fetcherOf(media, () => held, {
      onSessionExpired: () => signedOut++,
      now: () => now,
    });
    await fetchIt(`${ORIGIN}/a`, { headers: {} });
    await settle();
    expect(checks).toHaveLength(1);
    step = "401";
    await fetchIt(`${ORIGIN}/b`, { headers: {} });
    expect(signedOut).toBe(0);
    // The same session is held again (as a sign-in of the same object would): the old verdict is not trusted.
    held = SESSION;
    step = "403";
    now += 1_000;
    await fetchIt(`${ORIGIN}/c`, { headers: {} });
    await settle();
    expect(checks).toHaveLength(2);
  });

  it("a valid verdict that lands after the session left is not remembered for anyone", async () => {
    let held: Session | null = SESSION;
    let answer!: (v: unknown) => void;
    const { media, checks } = withListing(
      () => new Promise((resolve) => (answer = resolve)),
    );
    const fetchIt = await fetcherOf(media, () => held, {
      onSessionExpired: () => undefined,
      now: () => 1_000,
    });
    await fetchIt(`${ORIGIN}/a`, { headers: {} });
    expect(checks).toHaveLength(1);
    held = null; // signed out while the listing was in flight
    answer(ok([] as never));
    await settle();
    // The same object held again (as a sign-in of it would): the late verdict is not trusted, so a 403 asks again.
    held = SESSION;
    await fetchIt(`${ORIGIN}/b`, { headers: {} });
    await settle();
    expect(checks).toHaveLength(2);
    // The second listing is pending too, with its 20 s timer: answer it so no real timer outlives the test (a leaked one fires
    // in a later test file of the same worker and logs after the tests are done).
    answer(ok([] as never));
    await settle();
  });

  it("a refusal is never remembered as valid", async () => {
    jest.useFakeTimers({ now: 9_000_000 });
    let n = 0;
    const { media, checks } = withListing(() =>
      Promise.resolve(
        n++ === 0 ? refused("Timeout") : refused("SessionExpired"),
      ),
    );
    let signedOut = 0;
    const fetchIt = await fetcherOf(media, () => SESSION, {
      onSessionExpired: () => signedOut++,
    });
    await fetchIt(`${ORIGIN}/a`, { headers: {} });
    await jest.advanceTimersByTimeAsync(1);
    await fetchIt(`${ORIGIN}/b`, { headers: {} });
    await jest.advanceTimersByTimeAsync(1);
    expect(checks).toHaveLength(2);
    expect(signedOut).toBe(1);
  });
});

describe("the held session is compared by reference, and the holder keeps one", () => {
  it("with the real holder (one stable object until sign-out) a 401 signs out", async () => {
    const holder = new SessionHolder();
    holder.set(SESSION);
    expect(holder.current()).toBe(holder.current());
    let signedOut = 0;
    const media = stubMedia({
      authorizedBytes: () =>
        Promise.resolve(
          failure({ kind: "SessionExpired", causes: [] } as MediaServerError),
        ),
    }).media;
    const fetchIt = await fetcherOf(media, () => holder.current(), {
      onSessionExpired: () => signedOut++,
    });
    await fetchIt(`${ORIGIN}/a`, { headers: {} });
    expect(signedOut).toBe(1);
  });

  it("a getter that returned a copy every time would be refused before any request is sent (so no 401 is ever dropped silently)", async () => {
    let sent = 0;
    const media = stubMedia({
      authorizedBytes: () => {
        sent++;
        return Promise.resolve(
          failure({ kind: "SessionExpired", causes: [] } as MediaServerError),
        );
      },
    }).media;
    const target = await new ServerPlaybackSource(
      media,
      () => ({ ...SESSION }) as Session,
    ).describe(ITEM, 0);
    // The held-session check compares by reference at every step, so a copy is "no session": nothing is described or fetched.
    expect(target).toEqual({ kind: "none", reason: "noSession" });
    expect(sent).toBe(0);
  });
});

describe("a late 401 from a session that is no longer the held one", () => {
  it("on a media fetch signs nobody out", async () => {
    let held: Session | null = SESSION;
    let signedOut = 0;
    const media = stubMedia({
      authorizedBytes: async () => {
        // The viewer signed out (and another session may have signed in) while this request was in flight.
        held = null;
        return failure({
          kind: "SessionExpired",
          causes: [],
        } as MediaServerError);
      },
    }).media;
    const fetchIt = await fetcherOf(media, () => held, {
      onSessionExpired: () => signedOut++,
    });
    await fetchIt(`${ORIGIN}/a`, { headers: {} }).catch(() => undefined);
    expect(signedOut).toBe(0);
  });

  it("on the stream request signs nobody out", async () => {
    let held: Session | null = SESSION;
    let signedOut = 0;
    const { media } = stubMedia({
      playbackInfo: async () => {
        held = null;
        return failure({
          kind: "SessionExpired",
          causes: [],
        } as MediaServerError);
      },
    });
    await new ServerPlaybackSource(media, () => held, {
      onSessionExpired: () => signedOut++,
    }).describe(ITEM, 0);
    expect(signedOut).toBe(0);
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

describe("the player's fetch", () => {
  it("hands a segment on as the bytes it got", async () => {
    const { media } = stubMedia();
    const fetchIt = await fetcherOf(media, () => SESSION);
    const response = await fetchIt(`${ORIGIN}/Videos/${ITEM}/hls1/0.mp4`, {
      headers: {},
    });
    expect(response.ok).toBe(true);
    expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual(
      Array.from(BINARY),
    );
  });

  it("reads a playlist under the small cap; a segment gets the client's own", async () => {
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
      playlist: true,
      headers: {},
    });
    expect(new TextDecoder().decode(await playlist.arrayBuffer())).toBe(
      "#EXTM3U\n",
    );
    await fetchIt(`${ORIGIN}/Videos/x/hls1/0.mp4?a=1`, { headers: {} });
    await fetchIt(`${ORIGIN}/Videos/x/s/Subtitles/3/0/Stream.vtt`, {
      headers: {},
      subtitle: true,
    });
    expect(caps).toEqual([MAX_PLAYLIST_BYTES, undefined, MAX_SUBTITLE_BYTES]);
    // The subtitle file gets far less room than a segment (crew:security review of #161).
    expect(MAX_SUBTITLE_BYTES).toBe(1024 * 1024);
    // Jellyfin's media playlist for an 84-minute film measured 1,404,322 bytes, over the 1 MiB JSON cap.
    expect(MAX_PLAYLIST_BYTES).toBeGreaterThan(1_404_322);
    expect(MAX_PLAYLIST_BYTES).toBeGreaterThan(MAX_BODY_BYTES);
    // An upper bound too: the cap is not raised further by accident (crew:security review of #96).
    expect(MAX_PLAYLIST_BYTES).toBe(8 * 1024 * 1024);
  });

  it("caps a request by what the player says it is, not by its URL's suffix", async () => {
    const caps: (number | undefined)[] = [];
    const { media } = stubMedia({
      authorizedBytes: (_s, _u, o) => {
        caps.push(o.maxBytes);
        return Promise.resolve(ok(BINARY));
      },
    });
    const fetchIt = await fetcherOf(media, () => SESSION);
    await fetchIt(`${ORIGIN}/Videos/x/main.php?a=1`, {
      headers: {},
      playlist: true,
    });
    await fetchIt(`${ORIGIN}/Videos/x/main.m3u8?a=1`, { headers: {} });
    expect(caps).toEqual([MAX_PLAYLIST_BYTES, undefined]);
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
        tooBig(`${ORIGIN}/Videos/x/main.m3u8`, { headers: {}, playlist: true }),
      ).resolves.toMatchObject({ ok: false, status: 413 });
      const broken = await fetcherOf(answer([]), () => SESSION);
      await expect(
        broken(`${ORIGIN}/Videos/x/main.m3u8`, { headers: {}, playlist: true }),
      ).resolves.toMatchObject({ ok: false, status: 500 });
    } finally {
      spy.mockRestore();
    }
    const feed = lines.filter((line) => line.includes("feed:playlist"));
    expect(feed).toHaveLength(2);
    expect(feed[0]).toContain("kind=toolarge");
    expect(feed[1]).toContain("kind=servererror");
  });

  it("an over-cap answer is a 413, which the player does not retry; a server error with no such cause still throws", async () => {
    const answer = (causes: string[]) =>
      stubMedia({
        authorizedBytes: () =>
          Promise.resolve(
            failure({ kind: "ServerError", causes } as MediaServerError),
          ),
      }).media;
    const big = await fetcherOf(answer([TOO_LARGE_CAUSE]), () => SESSION);
    await expect(
      big(`${ORIGIN}/s/0.mp4`, { headers: {} }),
    ).resolves.toMatchObject({ ok: false, status: 413 });
    // A server error with no such cause is a 500 answer, so the player sees its status (it fails a first segment at once).
    const other = await fetcherOf(answer([]), () => SESSION);
    await expect(
      other(`${ORIGIN}/s/0.mp4`, { headers: {} }),
    ).resolves.toMatchObject({ ok: false, status: 500 });
    // The cause alone is not enough: it is a ServerError's, and a 404 that somehow carried it stays a 404.
    const notFound = await fetcherOf(
      stubMedia({
        authorizedBytes: () =>
          Promise.resolve(
            failure({
              kind: "NotFound",
              causes: [TOO_LARGE_CAUSE],
            } as MediaServerError),
          ),
      }).media,
      () => SESSION,
    );
    await expect(
      notFound(`${ORIGIN}/s/0.mp4`, { headers: {} }),
    ).resolves.toMatchObject({ ok: false, status: 404 });
  });

  it("an answer with no status in it (a timeout, no connection) still throws, as before", async () => {
    for (const kind of ["Timeout", "Unknown", "Redirected"] as const) {
      const media = stubMedia({
        authorizedBytes: () =>
          Promise.resolve(failure({ kind, causes: [] } as MediaServerError)),
      }).media;
      const f = await fetcherOf(media, () => SESSION);
      await expect(f(`${ORIGIN}/s/0.mp4`, { headers: {} })).rejects.toThrow();
    }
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
    /** An honest following transport: every answer says it came from the URL asked for. */
    async send(request: RawRequest): Promise<RawResponse> {
      const answer = await this.answer(request);
      return answer.kind === "response"
        ? { ...answer, finalUrl: request.url }
        : answer;
    }
    private answer(request: RawRequest): Promise<RawResponse> {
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

  describe("the byte warm-up with a hostile playlist (the real client decides what is sent)", () => {
    const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
    const hostile: Array<[string, string, string]> = [
      ["a foreign absolute segment", "", "https://evil.example/1.mp4"],
      [
        "userinfo naming this host",
        "",
        `https://media.example@evil.example/x.mp4`,
      ],
      ["a protocol-relative segment", "", "//evil.example/x.mp4"],
      ["a segment climbing out of the item", "", "../../Users/Me/1.mp4"],
      ["a foreign init", "https://evil.example/init.mp4", "hls1/main/0.mp4"],
      ["a foreign variant", "main", "main"],
    ];
    it.each(hostile)(
      "%s: nothing is sent to it",
      async (name, mapUri, segment) => {
        const transport = new Serving();
        const real = transport.send.bind(transport);
        const text = (t: string): RawResponse => ({
          kind: "response",
          status: 200,
          location: null,
          body: "",
          bytes: new TextEncoder().encode(t),
        });
        transport.send = (request) => {
          if (
            name === "a foreign variant" &&
            request.url.endsWith("master.m3u8")
          )
            return Promise.resolve({
              ...text(
                "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nhttps://evil.example/m.m3u8\n",
              ),
              finalUrl: request.url,
            } as RawResponse);
          if (request.url.includes("main.m3u8") && mapUri !== "main") {
            const map = mapUri === "" ? "hls1/main/-1.mp4" : mapUri;
            return Promise.resolve({
              ...text(
                `#EXTM3U\n#EXT-X-MAP:URI="${map}"\n#EXTINF:6.0,\n${segment}\n`,
              ),
              finalUrl: request.url,
            } as RawResponse);
          }
          return real(request);
        };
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
        const source = new ServerPlaybackSource(
          {
            ...stubMedia().media,
            playbackInfo: (_s, item) =>
              Promise.resolve(
                ok(
                  playbackInfo(
                    item,
                    playSessionId("play-1"),
                    [
                      mediaSource(
                        mediaSourceId("src00001"),
                        null,
                        "mkv",
                        null,
                        false,
                        true,
                        true,
                      ),
                    ],
                    new HlsUrls(ADDRESS, item, null),
                  ),
                ),
              ),
            authorizedBytes: (s, u, o) => server.authorizedBytes(s, u, o),
          },
          () => session,
          { warmNeighbourBytes: true },
        );
        source.prepare(ITEM, 60_000, true);
        for (let i = 0; i < 20; i++) await flush();
        const sent = transport.seen.map((r) => r.url);
        expect(sent.filter((u) => u.includes("evil"))).toEqual([]);
        expect(sent.filter((u) => u.includes("/Users/Me/"))).toEqual([]);
        // Every request for bytes is under this item's own videos, on this origin.
        const bytes = transport.seen
          .filter((r) => r.as === "bytes")
          .map((r) => r.url);
        expect(bytes.length).toBeGreaterThan(0);
        for (const u of bytes)
          expect(u.startsWith(`${ORIGIN}/Videos/${ITEM}/`)).toBe(true);
        source.release();
      },
    );
  });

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

  /**
   * Walks the stream the way the player does, through the app's real Shaka fetch plugin (its origin rule included):
   * the master playlist, its first variant, the init segment, then the segments from the one holding the offset.
   * Rejects with the plugin's failure on the first request that fails.
   */
  async function feed(source: ServerPlaybackSource) {
    const target = await source.describe(ITEM, 6_500);
    if (target.kind !== "hlsMse") {
      throw new Error("setup");
    }
    const plugin = makeShakaFetch({
      fetch: target.fetch,
      headers: target.headers,
      playlistUrl: target.playlistUrl,
      operation: (promise, onAbort) => ({ promise, abort: onAbort }),
      error: (why: ShakaFailure) =>
        Object.assign(new Error("fixed"), { failure: why }),
    });
    // Shaka's request types: 0 a playlist, 1 a segment.
    const get = async (uri: string, type = 1): Promise<ArrayBuffer> =>
      (await plugin(uri, { uris: [uri] }, type).promise).data;
    const text = async (uri: string): Promise<string> =>
      new TextDecoder().decode(await get(uri, 0));
    const uris = (body: string): string[] =>
      body
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== "" && !line.startsWith("#"));
    const master = target.playlistUrl;
    const variant = new URL(uris(await text(master))[0], master).toString();
    const media = await text(variant);
    const appended: number[][] = [];
    const map = /#EXT-X-MAP:URI="([^"]+)"/.exec(media);
    if (map !== null) {
      appended.push(
        Array.from(
          new Uint8Array(await get(new URL(map[1], variant).toString())),
        ),
      );
    }
    let startMs = 0;
    const lines = media.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const extinf = /^#EXTINF:([0-9.]+)/.exec(lines[i]);
      if (extinf === null) continue;
      const durationMs = Number(extinf[1]) * 1000;
      const uri = lines[i + 1].trim();
      if (startMs + durationMs > target.startOffsetMs) {
        appended.push(
          Array.from(
            new Uint8Array(await get(new URL(uri, variant).toString())),
          ),
        );
      }
      startMs += durationMs;
    }
    return { outcome: "ended" as const, appended };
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
    // The client refuses the request off the item's video path; the plugin reports a fixed failure.
    await expect(feed(await setup(transport))).rejects.toMatchObject({
      failure: { kind: "network" },
    });
    // `/Users/Me` is the client's own binding call, not a byte fetch; no segment fetch may go there.
    expect(
      transport.seen.filter(
        (r) => r.as === "bytes" && r.url.includes("/Users/"),
      ),
    ).toEqual([]);
  });

  it("a segment on another origin is never requested, and the walk fails with a fixed refusal", async () => {
    const transport = new Serving();
    transport.evilSegment = true;
    await expect(feed(await setup(transport))).rejects.toMatchObject({
      failure: { kind: "refused" },
    });
    expect(transport.seen.some((r) => r.url.includes("evil.example"))).toBe(
      false,
    );
  });
});

describe("the app's own transport (the same in every build)", () => {
  it("verifies the server with a credential-free probe before a token call, and sends no token when that fails", async () => {
    const calls: { url: string; headers: Record<string, string> }[] = [];
    const fetchSpy = ((
      url: string,
      init: { headers: Record<string, string> },
    ) => {
      calls.push({ url, headers: init.headers });
      return Promise.reject(new Error("no network in tests"));
    }) as unknown as typeof fetch;
    const server = createMediaServer(
      createAppTransport(fetchSpy),
      memoryDeviceIds(),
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
    expect(calls.map((c) => c.url.replace(/^https?:\/\/[^/]+/, ""))).toEqual([
      "/System/Info/Public",
    ]);
    expect(calls.every((c) => c.headers.Authorization === undefined)).toBe(
      true,
    );
  });
});

// Level 2 on the stick (#85): a warm request in flight at a drop ran on until the target's lifetime ended. Through the app's REAL transport
// (`createAppTransport`) and a `fetch` that honours its signal: the signal of the warm request must be aborted at the drop, by whatever drops.
describe("a warm request in flight is cut at the drop, through the app's real transport", () => {
  const NEXT = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
  const OTHER = "cccccccccccccccccccccccccccccccc";
  const INFO = JSON.stringify({
    ServerName: "Synthetic",
    Version: "12.0.0",
    Id: SERVER_ID,
    ProductName: "Jellyfin Server",
    StartupWizardCompleted: true,
  });
  const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  const made: ServerPlaybackSource[] = [];
  afterEach(() => {
    for (const source of made.splice(0)) source.release();
  });

  function rig() {
    const hanging: { url: string; signal: AbortSignal | undefined }[] = [];
    const all: string[] = [];
    const fetchSpy = ((url: string, init: { signal?: AbortSignal }) => {
      all.push(url);
      if (url.endsWith("/System/Info/Public")) {
        const response = new Response(INFO, { status: 200 });
        // A real answer says where it came from (the transport checks the origin).
        Object.defineProperty(response, "url", { value: url });
        return Promise.resolve(response);
      }
      hanging.push({ url, signal: init.signal });
      // A throttled answer: nothing comes until the signal aborts.
      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => {
          reject(new Error("aborted"));
        });
      });
    }) as unknown as typeof fetch;
    const server = createMediaServer(
      createAppTransport(fetchSpy),
      memoryDeviceIds(),
    );
    const media: ServerMedia = {
      ...stubMedia({
        playbackInfo: (_s, item) =>
          Promise.resolve(
            ok(
              playbackInfo(
                item,
                playSessionId(`play-${item.value.slice(0, 4)}`),
                [
                  mediaSource(
                    mediaSourceId("src00001"),
                    null,
                    "mkv",
                    null,
                    false,
                    true,
                    true,
                  ),
                ],
                new HlsUrls(ADDRESS, item, null),
              ),
            ),
          ),
      }).media,
      authorizedBytes: (s, u, o) => server.authorizedBytes(s, u, o),
    };
    const source = new ServerPlaybackSource(media, () => SESSION, {
      warmNeighbourBytes: true,
    });
    made.push(source);
    return { source, hanging, all };
  }
  const warmRequest = async (
    source: ServerPlaybackSource,
    hanging: { url: string; signal: AbortSignal | undefined }[],
  ) => {
    source.prepare(NEXT, 60_000, true);
    for (let i = 0; i < 20 && hanging.length === 0; i++) await flush();
    expect(hanging.length).toBeGreaterThan(0);
    const request = hanging[hanging.length - 1];
    expect(request.signal).toBeDefined();
    expect(request.signal?.aborted).toBe(false);
    return request;
  };

  it("a tune of another channel aborts it", async () => {
    const { source, hanging } = rig();
    const request = await warmRequest(source, hanging);
    await source.describe(OTHER, 0);
    expect(request.signal?.aborted).toBe(true);
  });

  it("a tune of the warmed channel aborts it", async () => {
    const { source, hanging } = rig();
    const request = await warmRequest(source, hanging);
    await source.describe(NEXT, 0);
    expect(request.signal?.aborted).toBe(true);
  });

  it("a release aborts it", async () => {
    const { source, hanging } = rig();
    const request = await warmRequest(source, hanging);
    source.release();
    expect(request.signal?.aborted).toBe(true);
  });

  // Evidence for the next stick run: whether the app aborted at the drop, and how long the request then took to settle. Fixed words and
  // whole numbers (the trace rules).
  it("says in the debug trace that it aborted a request in flight, and that the request settled aborted", async () => {
    const lines: string[] = [];
    const spy = jest.spyOn(console, "log").mockImplementation((l: unknown) => {
      lines.push(String(l));
    });
    try {
      const { source, hanging } = rig();
      await warmRequest(source, hanging);
      await source.describe(OTHER, 0);
      await flush();
      await flush();
    } finally {
      spy.mockRestore();
    }
    expect(lines).toContain("[sb-debug] warm:abort kind=drop n=1");
    expect(
      lines.filter((l) =>
        /^\[sb-debug\] warm:settled kind=aborted n=\d+$/.test(l),
      ),
    ).toHaveLength(1);
  });
});

describe("the time marks (debug trace: server and tunnel time apart from the app's)", () => {
  async function marks(run: () => Promise<void>): Promise<string[]> {
    const lines: string[] = [];
    const spy = jest
      .spyOn(console, "log")
      .mockImplementation((line: unknown) => {
        lines.push(String(line));
      });
    try {
      await run();
    } finally {
      spy.mockRestore();
    }
    return lines.filter((l) => l.includes(":ms "));
  }

  /** A media whose answers take the given ms on the source's clock, and a source on that clock. */
  function timed(
    takes: { info: number; playlist: number; segment: number },
    capabilitiesMs = 0,
  ) {
    let now = 5_000;
    const { media } = stubMedia({
      playbackInfo: (_session, item) => {
        now += takes.info;
        return Promise.resolve(
          ok(
            playbackInfo(
              item,
              playSessionId("play-1"),
              [SOURCE],
              new HlsUrls(ADDRESS, item, null),
            ),
          ),
        );
      },
      authorizedBytes: (_session, _url, options) => {
        now +=
          options?.maxBytes === MAX_PLAYLIST_BYTES
            ? takes.playlist
            : takes.segment;
        return Promise.resolve(ok(BINARY));
      },
    });
    const source = new ServerPlaybackSource(media, () => SESSION, {
      now: () => now,
      capabilities: () => {
        now += capabilitiesMs;
        return Promise.resolve(FALLBACK_CAPABILITIES);
      },
    });
    return source;
  }

  it("a describe says the server's answer (info) and the whole describe, so the rest is the app's", async () => {
    const source = timed({ info: 120, playlist: 0, segment: 0 }, 15);
    const out = await marks(async () => {
      await source.describe(ITEM, 0);
    });
    expect(out).toEqual([
      "[sb-debug] tune:ms kind=info n=120",
      "[sb-debug] tune:ms kind=describe n=135",
    ]);
  });

  it("every playlist is timed, the first as the master and the rest as media, and the first three segments, in order; no other request", async () => {
    const source = timed({ info: 1, playlist: 40, segment: 90 });
    const out = await marks(async () => {
      const target = await source.describe(ITEM, 0);
      if (target.kind !== "hlsMse") throw new Error("setup");
      const playlist = { headers: {}, playlist: true };
      await target.fetch(`${ORIGIN}/a.m3u8`, playlist);
      await target.fetch(`${ORIGIN}/b.m3u8`, playlist);
      await target.fetch(`${ORIGIN}/c.m3u8`, playlist);
      for (let i = 1; i <= 5; i++) {
        await target.fetch(`${ORIGIN}/s${i}.mp4`, { headers: {} });
      }
      await target.fetch(`${ORIGIN}/x.vtt`, { headers: {}, subtitle: true });
    });
    expect(out.filter((l) => l.includes("feed:ms"))).toEqual([
      "[sb-debug] feed:ms kind=master n=40",
      "[sb-debug] feed:ms kind=media n=40",
      "[sb-debug] feed:ms kind=media n=40",
      "[sb-debug] feed:ms kind=seg1 n=90",
      "[sb-debug] feed:ms kind=seg2 n=90",
      "[sb-debug] feed:ms kind=seg3 n=90",
    ]);
  });

  it("each stream is timed afresh, and a first request that failed or threw is timed too", async () => {
    const source = timed({ info: 1, playlist: 7, segment: 9 });
    const out = await marks(async () => {
      for (let i = 0; i < 2; i++) {
        const target = await source.describe(ITEM, 0);
        if (target.kind !== "hlsMse") throw new Error("setup");
        await target.fetch(`${ORIGIN}/a.m3u8`, { headers: {}, playlist: true });
      }
    });
    expect(out.filter((l) => l.includes("feed:ms"))).toEqual([
      "[sb-debug] feed:ms kind=master n=7",
      "[sb-debug] feed:ms kind=master n=7",
    ]);
    for (const [how, answer] of [
      [
        "failed",
        () =>
          Promise.resolve(
            failure({ kind: "ServerError", causes: [] } as MediaServerError),
          ),
      ],
      ["threw", () => Promise.reject(new Error("synthetic"))],
    ] as const) {
      let t = 0;
      const media = stubMedia({
        authorizedBytes: () => {
          t += 33;
          return answer();
        },
      }).media;
      const failedOut = await marks(async () => {
        const f = await fetcherOf(media, () => SESSION, { now: () => t });
        const asked = f(`${ORIGIN}/a.m3u8`, { headers: {}, playlist: true });
        // A failure is a 500 answer to the player; a throw is a throw.
        if (how === "failed") {
          await expect(asked).resolves.toMatchObject({ ok: false });
        } else {
          await expect(asked).rejects.toThrow();
        }
      });
      expect([how, failedOut.filter((l) => l.includes("feed:ms"))]).toEqual([
        how,
        ["[sb-debug] feed:ms kind=master n=33"],
      ]);
    }
  });

  it("prints only fixed words and whole numbers: no address, no id, no url", async () => {
    const source = timed({ info: 5, playlist: 5, segment: 5 });
    const out = await marks(async () => {
      const target = await source.describe(ITEM, 0);
      if (target.kind !== "hlsMse") throw new Error("setup");
      await target.fetch(`${ORIGIN}/a.m3u8`, { headers: {}, playlist: true });
    });
    expect(out.length).toBeGreaterThan(0);
    for (const line of out) {
      expect(line).toMatch(/^\[sb-debug\] (tune|feed):ms kind=[a-z]+ n=\d+$/);
    }
  });
});

describe("ServerPlaybackSource dropNextUp while it is still being asked for", () => {
  const NEXT = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

  it("stops the late answer's PlaySession, keeps none of it, and the tune asks again", async () => {
    const { media, stopped, gates } = gatedMedia();
    const source = new ServerPlaybackSource(media, () => SESSION);
    source.prepare(NEXT, 55_000, false, true);
    await settle();
    source.dropNextUp();
    gates[0]();
    await settle();
    expect(stopped).toEqual(["play-1"]);
    const described = source.describe(NEXT, 0);
    await settle();
    expect(gates).toHaveLength(2);
    gates[1]();
    const target = await described;
    if (target.kind !== "hlsMse") throw new Error("setup");
    expect(target.report?.playSessionId?.value).toBe("play-2");
    source.release();
  });

  it("sends no request when it is dropped while the capabilities are still being read", async () => {
    const { media, asked } = stubMedia();
    let ready: () => void = () => undefined;
    const capabilities = new Promise<typeof FALLBACK_CAPABILITIES>(
      (resolve) => {
        ready = () => resolve(FALLBACK_CAPABILITIES);
      },
    );
    const source = new ServerPlaybackSource(media, () => SESSION, {
      capabilities: () => capabilities,
    });
    source.prepare(NEXT, 55_000, false, true);
    source.dropNextUp();
    ready();
    await settle();
    expect(asked).toEqual([]);
    source.release();
  });
});
