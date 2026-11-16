import type { FeederFetch } from "./hlsFeeder";
import {
  PlayerController,
  type MediaSourceLike,
  type PlayerErrorKind,
  type PlayerLike,
  type PlayerPlatform,
} from "./playerController";
import type { PlaybackTarget } from "../playbackSource";

const URL_ = "http://test.invalid/s/media.m3u8";
const MEDIA = `#EXTM3U
#EXT-X-MAP:URI="init.mp4"
#EXTINF:4,
seg0.m4s
#EXTINF:4,
seg1.m4s
`;

type Log = string[];

class FakePlayer implements PlayerLike {
  currentTime = 0;
  buffered = { length: 0, end: () => 0 };
  private listeners = new Map<string, (() => void)[]>();
  private source: FakeMediaSource | null = null;
  constructor(
    readonly id: number,
    private readonly log: Log,
    readonly failInit = false,
    readonly failDeinit = false,
  ) {}
  initialize() {
    this.log.push(`p${this.id}.initialize`);
    return this.failInit
      ? Promise.reject(new Error("boom http://x"))
      : Promise.resolve();
  }
  deinitialize() {
    this.log.push(`p${this.id}.deinitialize`);
    return this.failDeinit
      ? Promise.reject(new Error("boom"))
      : Promise.resolve();
  }
  pause() {
    this.log.push(`p${this.id}.pause`);
  }
  play() {
    this.log.push(`p${this.id}.play`);
  }
  set src(value: string) {
    this.log.push(`p${this.id}.src`);
    this.source = FakeMediaSource.byUrl.get(value) ?? null;
    this.source?.open(); // the event can fire inside the setter
  }
  get src() {
    return "";
  }
  addEventListener(type: string, listener: () => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  emit(type: string) {
    this.listeners.get(type)?.forEach((l) => l());
  }
}

class FakeMediaSource implements MediaSourceLike {
  static byUrl = new Map<string, FakeMediaSource>();
  /** Buffer types containing this are refused, as a platform that cannot take the codec does. */
  static refuse: string | null = null;
  readyState = "closed";
  ended = false;
  appended: string[] = [];
  private open_: (() => void)[] = [];
  constructor(private readonly log: Log) {}
  addEventListener(_type: "sourceopen", l: () => void) {
    this.log.push("ms.listen");
    this.open_.push(l);
  }
  open() {
    this.readyState = "open";
    this.open_.forEach((l) => l());
  }
  addSourceBuffer(type: string) {
    this.log.push(`ms.addSourceBuffer ${type}`);
    if (
      FakeMediaSource.refuse !== null &&
      type.includes(FakeMediaSource.refuse)
    ) {
      throw new Error("NotSupportedError http://x");
    }
    const appended = this.appended;
    const done: (() => void)[] = [];
    return {
      addEventListener: (_t: "updateend", l: () => void) => done.push(l),
      appendBuffer: (data: ArrayBuffer) => {
        appended.push(new TextDecoder().decode(new Uint8Array(data)));
        queueMicrotask(() => done.splice(0).forEach((l) => l()));
      },
    };
  }
  endOfStream() {
    this.ended = true;
  }
}

function setup(options: { failInit?: boolean; failDeinit?: boolean } = {}) {
  const log: Log = [];
  const players: FakePlayer[] = [];
  const sources: FakeMediaSource[] = [];
  const drawn: (FakePlayer | null)[] = [];
  const errors: PlayerErrorKind[] = [];
  const requests: string[] = [];
  let status: Record<string, number> = {};
  let gate: Promise<void> = Promise.resolve();
  const fetchFn: FeederFetch = async (url) => {
    requests.push(url.split("/").pop() ?? "");
    await gate;
    const code = status[url.split("/").pop() ?? ""] ?? 200;
    const text = url.endsWith("media.m3u8")
      ? MEDIA
      : (url.split("/").pop() ?? "");
    return {
      ok: code < 300,
      status: code,
      text: () => Promise.resolve(text),
      arrayBuffer: () =>
        Promise.resolve(new TextEncoder().encode(text).buffer as ArrayBuffer),
    };
  };
  const platform: PlayerPlatform<FakePlayer> = {
    createPlayer: () => {
      const p = new FakePlayer(
        players.length + 1,
        log,
        options.failInit,
        options.failDeinit,
      );
      players.push(p);
      return p;
    },
    createMediaSource: () => {
      const ms = new FakeMediaSource(log);
      sources.push(ms);
      return ms;
    },
    createObjectUrl: (ms) => {
      const url = `blob:${sources.length}`;
      FakeMediaSource.byUrl.set(url, ms as FakeMediaSource);
      return url;
    },
  };
  const controller = new PlayerController<FakePlayer>({
    platform,
    sleep: () => Promise.resolve(),
    onPlayer: (p) => drawn.push(p),
    onError: (k) => errors.push(k),
    attachDelayMs: 0,
  });
  const target = (
    startOffsetMs = 0,
    extra: Partial<Extract<PlaybackTarget, { kind: "hlsMse" }>> = {},
  ): Extract<PlaybackTarget, { kind: "hlsMse" }> => ({
    kind: "hlsMse",
    playlistUrl: URL_,
    headers: {},
    fetch: fetchFn,
    sourceBufferType: 'video/mp4; codecs="avc1.4d401e"',
    startOffsetMs,
    ...extra,
  });
  return {
    controller,
    target,
    log,
    players,
    sources,
    drawn,
    errors,
    requests,
    setStatus: (s: Record<string, number>) => (status = s),
    hold: () => {
      let release!: () => void;
      gate = new Promise<void>((r) => (release = r));
      return release;
    },
  };
}

afterEach(() => {
  FakeMediaSource.refuse = null;
});

const settle = () => new Promise<void>((r) => setTimeout(r, 20));

describe("PlayerController", () => {
  it("listens for sourceopen before it sets src, then feeds init and segments in order", async () => {
    const t = setup();
    t.controller.start(t.target());
    await settle();
    expect(t.log.indexOf("ms.listen")).toBeGreaterThan(-1);
    expect(t.log.indexOf("ms.listen")).toBeLessThan(t.log.indexOf("p1.src"));
    expect(t.sources[0].appended).toEqual(["init.mp4", "seg0.m4s", "seg1.m4s"]);
    expect(t.sources[0].ended).toBe(true);
    expect(t.drawn).toEqual([t.players[0]]);
    expect(t.errors).toEqual([]);
  });

  it("seeks to the offset once the first segment is in", async () => {
    const t = setup();
    t.controller.start(t.target(5000));
    await settle();
    expect(t.players[0].currentTime).toBe(5);
    expect(t.sources[0].appended).toEqual(["init.mp4", "seg1.m4s"]);
  });

  it("has no position until the first segment's start jump, then the player's (#132)", async () => {
    const t = setup();
    t.controller.start(t.target(5000));
    expect(t.controller.positionMs()).toBeNull();
    await settle();
    expect(t.controller.positionMs()).toBe(5000);
    t.players[0].currentTime = 12.3456;
    expect(t.controller.positionMs()).toBe(12346);
  });

  it("reports a missing segment as a stream error and stops asking", async () => {
    const t = setup();
    t.setStatus({ "seg0.m4s": 404 });
    t.controller.start(t.target());
    await settle();
    expect(t.errors).toEqual(["stream"]);
    expect(t.requests).toEqual(["media.m3u8", "init.mp4", "seg0.m4s"]);
  });

  it("reports a player error event once, and a failed initialize as a player error", async () => {
    const t = setup();
    t.controller.start(t.target());
    await settle();
    t.players[0].emit("error");
    expect(t.errors).toEqual(["player"]);

    const failing = setup({ failInit: true });
    failing.controller.start(failing.target());
    await settle();
    expect(failing.errors).toEqual(["player"]);
    expect(failing.drawn).toEqual([]);
  });

  it("stop releases the player, hides it, and sends no request after it", async () => {
    const t = setup();
    const release = t.hold();
    t.controller.start(t.target());
    await settle();
    expect(t.requests).toEqual(["media.m3u8"]);
    const stopped = t.controller.stop();
    release();
    await stopped;
    await settle();
    expect(t.requests).toEqual(["media.m3u8"]);
    expect(t.log).toContain("p1.deinitialize");
    expect(t.drawn).toEqual([t.players[0], null]);
    // The release ends the stream before the player goes (#124); the cancelled feed itself does not.
    expect(t.sources[0].ended).toBe(true);
    expect(t.errors).toEqual([]);
  });

  it("releases the first player before it makes the second, and only the second feeds", async () => {
    const t = setup();
    const release = t.hold();
    t.controller.start(t.target());
    await settle();
    t.controller.start(t.target(4000));
    release();
    await settle();
    expect(t.log.indexOf("p1.deinitialize")).toBeLessThan(
      t.log.indexOf("p2.initialize"),
    );
    expect(t.sources[1].appended).toEqual(["init.mp4", "seg1.m4s"]);
    expect(t.sources[0].appended).toEqual([]);
    expect(t.errors).toEqual([]);
  });

  it("releases a player whose initialize was overtaken by a stop", async () => {
    const t = setup();
    t.controller.start(t.target());
    await t.controller.stop();
    await settle();
    expect(t.requests).toEqual([]);
    if (t.players.length > 0) expect(t.log).toContain("p1.deinitialize");
  });

  it("survives a player that fails to release, and a second stop", async () => {
    const t = setup({ failDeinit: true });
    t.controller.start(t.target());
    await settle();
    await expect(t.controller.stop()).resolves.toBeUndefined();
    await expect(t.controller.stop()).resolves.toBeUndefined();
    expect(t.errors).toEqual([]);
  });

  describe("a source buffer type chosen from the init segment", () => {
    const WITH_SOUND = 'video/mp4; codecs="avc1.640029,mp4a.40.2"';
    const SILENT = 'video/mp4; codecs="avc1.640029"';

    it("opens the buffer with the type chosen from the first thing appended, the init segment", async () => {
      const t = setup();
      const seen: string[] = [];
      t.controller.start(
        t.target(0, {
          sourceBufferType: (data) => {
            seen.push(new TextDecoder().decode(new Uint8Array(data)));
            return { type: SILENT, hasAudio: false };
          },
        }),
      );
      await settle();
      expect(seen).toEqual(["init.mp4"]);
      expect(t.log).toContain(`ms.addSourceBuffer ${SILENT}`);
      expect(t.sources[0].appended).toEqual([
        "init.mp4",
        "seg0.m4s",
        "seg1.m4s",
      ]);
      expect(t.errors).toEqual([]);
    });

    it("a stream with sound that the platform's buffer refuses is an audio error, not a stream one", async () => {
      const t = setup();
      FakeMediaSource.refuse = "mp4a";
      t.controller.start(
        t.target(0, {
          sourceBufferType: () => ({ type: WITH_SOUND, hasAudio: true }),
        }),
      );
      await settle();
      expect(t.errors).toEqual(["audio"]);
    });

    it("a player error after a stream with sound was accepted is reported as the sound's", async () => {
      const t = setup();
      t.controller.start(
        t.target(0, {
          sourceBufferType: () => ({ type: WITH_SOUND, hasAudio: true }),
        }),
      );
      await settle();
      t.players[0].emit("error");
      expect(t.errors).toEqual(["audio"]);
    });

    it("a player error on a silent stream stays a player error", async () => {
      const t = setup();
      t.controller.start(
        t.target(0, {
          sourceBufferType: () => ({ type: SILENT, hasAudio: false }),
        }),
      );
      await settle();
      t.players[0].emit("error");
      expect(t.errors).toEqual(["player"]);
    });

    it("an init segment that cannot be read is a stream error, and nothing more is fetched", async () => {
      const t = setup();
      t.controller.start(
        t.target(0, {
          sourceBufferType: () => {
            throw new Error("unreadable http://x");
          },
        }),
      );
      await settle();
      expect(t.errors).toEqual(["stream"]);
      expect(t.requests).toEqual(["media.m3u8", "init.mp4"]);
    });
  });
});
