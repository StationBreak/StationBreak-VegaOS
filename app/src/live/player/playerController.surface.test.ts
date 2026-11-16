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
