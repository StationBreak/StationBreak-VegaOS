import {
  PlayerController,
  type PlayerLike,
  type PlayerPlatform,
} from "./playerController";
import type { PlaybackTarget } from "../playbackSource";
import type { EngineFailure, StreamEngine } from "./streamEngine";

// The fakes here take the place of the platform's player and engine, the way playerController.test.ts's do: enough of
// the shapes to let `start` reach a current player, with the engine's load finishing at once so nothing else happens.
// The player and the engine record their calls in one log, in order, which is what #124 is about.

// A player without the optional surface methods, so the controller's calls through them stay safe. `FakePlayer` below
// adds them and records what it is asked to do.
class BarePlayer implements PlayerLike {
  currentTime = 0;
  buffered = { length: 0, end: () => 0 };

  constructor(
    readonly id: number,
    readonly events: string[],
  ) {}

  initialize(): Promise<void> {
    this.events.push("initialize");
    return Promise.resolve();
  }

  deinitialize(): Promise<void> {
    this.events.push("deinitialize");
    return Promise.resolve();
  }

  pause(): void {}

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
  setCaptionViewHandle(handle: string): void {
    this.events.push(`setCaptionViewHandle:${handle}`);
  }
  clearCaptionViewHandle(handle: string): void {
    this.events.push(`clearCaptionViewHandle:${handle}`);
  }
}

class FakeEngine implements StreamEngine {
  constructor(
    readonly id: number,
    private readonly events: string[],
  ) {}

  load(_startSeconds: number): Promise<EngineFailure | null> {
    return Promise.resolve(null);
  }

  onError(_listener: (failure: EngineFailure) => void): void {}

  destroy(): Promise<void> {
    this.events.push(`destroy-${this.id}`);
    return Promise.resolve();
  }
}

const target: Extract<PlaybackTarget, { kind: "hlsMse" }> = {
  kind: "hlsMse",
  playlistUrl: "http://test.invalid/s/media.m3u8",
  headers: {},
  fetch: async () => {
    throw new Error("the controller must not fetch");
  },
  startOffsetMs: 0,
  route: "transcode",
};

const settle = () => new Promise<void>((r) => setTimeout(r, 20));

function setup(options: { releaseSettleMs?: number } = {}) {
  const events: string[] = [];
  let made = 0;
  const platform: PlayerPlatform<FakePlayer> = {
    createPlayer: () => {
      const id = ++made;
      events.push(`create-${id}`);
      return new FakePlayer(id, events);
    },
    createEngine: (player, _source) => {
      events.push(`engine-${player.id}`);
      return new FakeEngine(player.id, events);
    },
  };
  const controller = new PlayerController<FakePlayer>({
    platform,
    sleep: (ms: number) => {
      if (ms > 0) events.push(`sleep-${ms}`);
      return Promise.resolve();
    },
    onPlayer: () => undefined,
    onError: () => undefined,
    attachDelayMs: 0,
    releaseSettleMs: options.releaseSettleMs,
  });
  return { controller, events };
}

describe("PlayerController surface handles", () => {
  it("gives a surface attached before start to the player once it has initialized", async () => {
    const t = setup();
    t.controller.attachSurface("h1");
    t.controller.start(target);
    await settle();
    expect(t.events).toEqual([
      "create-1",
      "initialize",
      "setSurfaceHandle:h1",
      "engine-1",
    ]);
  });

  it("gives a surface attached after start to the current player", async () => {
    const t = setup();
    t.controller.start(target);
    await settle();
    t.controller.attachSurface("h1");
    expect(t.events).toEqual([
      "create-1",
      "initialize",
      "engine-1",
      "setSurfaceHandle:h1",
    ]);
  });

  it("clears the surface before releasing the player on stop", async () => {
    const t = setup();
    t.controller.attachSurface("h1");
    t.controller.start(target);
    await settle();
    await t.controller.stop();
    expect(t.events).toEqual([
      "create-1",
      "initialize",
      "setSurfaceHandle:h1",
      "engine-1",
      "clearSurfaceHandle:h1",
      "destroy-1",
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
      "create-1",
      "initialize",
      "setSurfaceHandle:h1",
      "engine-1",
      "clearSurfaceHandle:h1",
      "destroy-1",
      "deinitialize",
      "create-2",
      "initialize",
      "setSurfaceHandle:h1",
      "engine-2",
    ]);
  });

  it("clears the surface on detach; a later start gives the player no handle", async () => {
    const t = setup();
    t.controller.attachSurface("h1");
    t.controller.start(target);
    await settle();
    t.controller.detachSurface("h1");
    expect(t.events).toEqual([
      "create-1",
      "initialize",
      "setSurfaceHandle:h1",
      "engine-1",
      "clearSurfaceHandle:h1",
    ]);
    t.controller.start(target);
    await settle();
    expect(t.events).toEqual([
      "create-1",
      "initialize",
      "setSurfaceHandle:h1",
      "engine-1",
      "clearSurfaceHandle:h1",
      "destroy-1",
      "deinitialize",
      "create-2",
      "initialize",
      "engine-2",
    ]);
  });

  it("works with a player that has no surface methods", async () => {
    const events: string[] = [];
    let made = 0;
    const platform: PlayerPlatform<BarePlayer> = {
      createPlayer: () => {
        const id = ++made;
        events.push(`create-${id}`);
        return new BarePlayer(id, events);
      },
      createEngine: (player, _source) => {
        events.push(`engine-${player.id}`);
        return new FakeEngine(player.id, events);
      },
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
    expect(events).toEqual([
      "create-1",
      "initialize",
      "engine-1",
      "destroy-1",
      "deinitialize",
    ]);
  });
});

describe("PlayerController hand-over between tunes (#124)", () => {
  it("clears the surface, destroys the engine, deinitialises, settles, then makes the next player", async () => {
    const t = setup({ releaseSettleMs: 500 });
    t.controller.attachSurface("h1");
    t.controller.start(target);
    await settle();
    t.controller.start(target);
    await settle();
    const second = t.events.indexOf("create-2");
    expect(t.events.slice(0, second + 1)).toEqual([
      "create-1",
      "initialize",
      "setSurfaceHandle:h1",
      "engine-1",
      "clearSurfaceHandle:h1",
      "destroy-1",
      "deinitialize",
      "sleep-500",
      "create-2",
    ]);
  });
});

describe("PlayerController captions view handles (#88)", () => {
  it("gives the captions view after the surface once the player has initialized, and takes both back on stop", async () => {
    const t = setup();
    t.controller.attachCaptions("c1");
    t.controller.attachSurface("h1");
    t.controller.start(target);
    await settle();
    await t.controller.stop();
    expect(t.events).toEqual([
      "create-1",
      "initialize",
      "setSurfaceHandle:h1",
      "setCaptionViewHandle:c1",
      "engine-1",
      "clearCaptionViewHandle:c1",
      "clearSurfaceHandle:h1",
      "destroy-1",
      "deinitialize",
    ]);
  });

  it("gives a captions view made after start to the current player, and takes it back when the view goes", async () => {
    const t = setup();
    t.controller.start(target);
    await settle();
    t.controller.attachCaptions("c1");
    t.controller.attachCaptions("c1");
    t.controller.detachCaptions("c1");
    t.controller.start(target);
    await settle();
    expect(t.events).toEqual([
      "create-1",
      "initialize",
      "engine-1",
      "setCaptionViewHandle:c1",
      "clearCaptionViewHandle:c1",
      "destroy-1",
      "deinitialize",
      "create-2",
      "initialize",
      "engine-2",
    ]);
  });
});
