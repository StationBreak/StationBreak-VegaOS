import type { FeederFetch } from "./hlsFeeder";
import {
  PlayerController,
  type MediaSourceLike,
  type PlayerLike,
  type PlayerPlatform,
} from "./playerController";
import type { PlaybackTarget } from "../playbackSource";

// The fakes here take the place of the platform's player and media source, the way playerController.transport.test.ts's
// do: enough of the shapes to let `start` reach a current player, with the feed failing at once so nothing else happens.
// The player also records the surface calls in order with initialize/deinitialize, which is what #124 is about.

// A player without the optional surface methods, so the controller's calls through them stay safe. `FakePlayer` below
// adds them and records what it is asked to do.
class BarePlayer implements PlayerLike {
  currentTime = 0;
  buffered = { length: 0, end: () => 0 };
  paused = false;
  src = "";
  // The surface calls and the lifecycle, in the order the controller made them.
  readonly events: string[];

  constructor(events: string[]) {
    this.events = events;
  }

  initialize(): Promise<void> {
    this.events.push("initialize");
    return Promise.resolve();
  }

  deinitialize(): Promise<void> {
    this.events.push("deinitialize");
    return Promise.resolve();
  }

  pause(): void {
    this.paused = true;
  }

  play(): void {}

  addEventListener(_type: string, _listener: () => void): void {}
}

class FakePlayer extends BarePlayer {
  setSurfaceHandle(handle: string): void {
    this.events.push(`setSurfaceHandle:${handle}`);
  }

  clearSurfaceHandle(handle: string): void {
    this.events.push(`clearSurfaceHandle:${handle}`);
  }
}

class FakeMediaSource implements MediaSourceLike {
  readyState = "closed";
  addEventListener(_type: "sourceopen", _listener: () => void): void {}
  addSourceBuffer(_type: string): never {
    throw new Error("the fake feed never appends");
  }
  endOfStream(): void {}
}

// The playlist is never there, so the feed stops at once; the controller still holds the player it made.
const fetchFails: FeederFetch = async () => ({
  ok: false,
  status: 404,
  text: () => Promise.resolve(""),
  arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
});

const target: Extract<PlaybackTarget, { kind: "hlsMse" }> = {
  kind: "hlsMse",
  playlistUrl: "http://test.invalid/s/media.m3u8",
  headers: {},
  fetch: fetchFails,
  sourceBufferType: 'video/mp4; codecs="avc1.4d401e"',
  startOffsetMs: 0,
};

const settle = () => new Promise<void>((r) => setTimeout(r, 20));

function setup() {
  const events: string[] = [];
  const platform: PlayerPlatform<FakePlayer> = {
    createPlayer: () => new FakePlayer(events),
    createMediaSource: () => new FakeMediaSource(),
    createObjectUrl: () => "blob:test",
  };
  const controller = new PlayerController<FakePlayer>({
    platform,
    sleep: () => Promise.resolve(),
    onPlayer: () => undefined,
    onError: () => undefined,
    attachDelayMs: 0,
  });
  return { controller, events };
}

describe("PlayerController surface handles", () => {
  it("gives a surface attached before start to the player once it has initialized", async () => {
    const t = setup();
    t.controller.attachSurface("h1");
    t.controller.start(target);
    await settle();
    expect(t.events).toEqual(["initialize", "setSurfaceHandle:h1"]);
  });

  it("gives a surface attached after start to the current player", async () => {
    const t = setup();
    t.controller.start(target);
    await settle();
    t.controller.attachSurface("h1");
    expect(t.events).toEqual(["initialize", "setSurfaceHandle:h1"]);
  });

  it("clears the surface before releasing the player on stop", async () => {
    const t = setup();
    t.controller.attachSurface("h1");
    t.controller.start(target);
    await settle();
    await t.controller.stop();
    expect(t.events).toEqual([
      "initialize",
      "setSurfaceHandle:h1",
      "clearSurfaceHandle:h1",
      "deinitialize",
    ]);
  });

  it("clears and releases the first player before the second is given the surface", async () => {
    const t = setup();
    t.controller.attachSurface("h1");
    t.controller.start(target);
    await settle();
    t.controller.start(target);
    await settle();
    expect(t.events).toEqual([
      "initialize",
      "setSurfaceHandle:h1",
      "clearSurfaceHandle:h1",
      "deinitialize",
      "initialize",
      "setSurfaceHandle:h1",
    ]);
  });

  it("clears the surface on detach; a later start gives the player no handle", async () => {
    const t = setup();
    t.controller.attachSurface("h1");
    t.controller.start(target);
    await settle();
    t.controller.detachSurface("h1");
    expect(t.events).toEqual([
      "initialize",
      "setSurfaceHandle:h1",
      "clearSurfaceHandle:h1",
    ]);
    t.controller.start(target);
    await settle();
    expect(t.events).toEqual([
      "initialize",
      "setSurfaceHandle:h1",
      "clearSurfaceHandle:h1",
      "deinitialize",
      "initialize",
    ]);
  });

  it("works with a player that has no surface methods", async () => {
    const events: string[] = [];
    const platform: PlayerPlatform<BarePlayer> = {
      createPlayer: () => new BarePlayer(events),
      createMediaSource: () => new FakeMediaSource(),
      createObjectUrl: () => "blob:test",
    };
    const controller = new PlayerController<BarePlayer>({
      platform,
      sleep: () => Promise.resolve(),
      onPlayer: () => undefined,
      onError: () => undefined,
      attachDelayMs: 0,
    });
    controller.attachSurface("h1");
    controller.start(target);
    await settle();
    await controller.stop();
    expect(events).toEqual(["initialize", "deinitialize"]);
  });
});

describe("PlayerController object URLs (#124)", () => {
  it("revokes each player's media source URL once it is dropped, not the next player's", async () => {
    const revoked: string[] = [];
    let made = 0;
    const players: { deinit: () => void }[] = [];
    const platform = {
      createPlayer: () => {
        const p = {
          currentTime: 0,
          buffered: { length: 0, end: () => 0 },
          src: "",
          initialize: () => Promise.resolve(),
          deinitialize: () => Promise.resolve(),
          pause: () => undefined,
          play: () => undefined,
          addEventListener: () => undefined,
        };
        players.push({ deinit: () => undefined });
        return p;
      },
      createMediaSource: () => ({
        readyState: "closed",
        addEventListener: () => undefined,
        addSourceBuffer: (): never => {
          throw new Error("never appends");
        },
        endOfStream: () => undefined,
      }),
      createObjectUrl: () => `blob:test-${++made}`,
      revokeObjectUrl: (url: string) => revoked.push(url),
    };
    const controller = new PlayerController({
      platform,
      sleep: () => Promise.resolve(),
      onPlayer: () => undefined,
      onError: () => undefined,
      attachDelayMs: 0,
    });
    const target = {
      kind: "hlsMse" as const,
      playlistUrl: "http://test.invalid/s/media.m3u8",
      headers: {},
      fetch: async () => ({
        ok: false,
        status: 404,
        text: () => Promise.resolve(""),
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
      }),
      sourceBufferType: 'video/mp4; codecs="avc1.4d401e"',
      startOffsetMs: 0,
    };
    controller.start(target);
    await new Promise((r) => setTimeout(r, 20));
    controller.start(target);
    await new Promise((r) => setTimeout(r, 20));
    expect(revoked).toEqual(["blob:test-1"]);
    controller.stop();
    await new Promise((r) => setTimeout(r, 20));
    expect(revoked).toEqual(["blob:test-1", "blob:test-2"]);
    expect(players.length).toBe(2);
  });
});

describe("PlayerController hand-over between tunes (#124)", () => {
  it("ends an open media source before deinitialising, then waits the settle time before the next player", async () => {
    const order: string[] = [];
    let made = 0;
    const platform = {
      createPlayer: () => {
        const n = ++made;
        order.push(`create-${n}`);
        return {
          currentTime: 0,
          buffered: { length: 0, end: () => 0 },
          src: "",
          initialize: () => Promise.resolve(),
          deinitialize: () => {
            order.push(`deinit-${n}`);
            return Promise.resolve();
          },
          pause: () => undefined,
          play: () => undefined,
          addEventListener: () => undefined,
        };
      },
      createMediaSource: () => ({
        readyState: "open",
        addEventListener: () => undefined,
        addSourceBuffer: (): never => {
          throw new Error("never appends");
        },
        endOfStream: () => {
          order.push("end");
        },
      }),
      createObjectUrl: () => "blob:test",
    };
    const controller = new PlayerController({
      platform,
      sleep: (ms: number) => {
        if (ms > 0) order.push(`sleep-${ms}`);
        return Promise.resolve();
      },
      onPlayer: () => undefined,
      onError: () => undefined,
      attachDelayMs: 0,
      releaseSettleMs: 500,
    });
    const target = {
      kind: "hlsMse" as const,
      playlistUrl: "http://test.invalid/s/media.m3u8",
      headers: {},
      fetch: async () => ({
        ok: false,
        status: 404,
        text: () => Promise.resolve(""),
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
      }),
      sourceBufferType: 'video/mp4; codecs="avc1.4d401e"',
      startOffsetMs: 0,
    };
    controller.start(target);
    await new Promise((r) => setTimeout(r, 20));
    controller.start(target);
    await new Promise((r) => setTimeout(r, 20));
    const second = order.indexOf("create-2");
    expect(order.slice(0, second + 1)).toEqual([
      "create-1",
      "end",
      "deinit-1",
      "sleep-500",
      "create-2",
    ]);
  });
});
