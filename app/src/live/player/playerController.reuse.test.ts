import type { FeederFetch } from "./hlsFeeder";
import {
  PlayerController,
  type MediaSourceLike,
  type PlayerErrorKind,
  type PlayerLike,
  type PlayerPlatform,
} from "./playerController";
import type { PlaybackTarget } from "../playbackSource";

// A fake platform for the reuse path (#124). The player counts its lifecycle calls, records every `src` it is given (a
// getter/setter stands in for the plain field), and keeps a set of listeners per type so a test can see the previous
// tune's listeners taken back. The feed fails at once, as in playerController.transport.test.ts, so only the player
// handoff and listener bookkeeping happen.
class FakePlayer implements PlayerLike {
  currentTime = 0;
  buffered = { length: 0, end: () => 0 };
  paused = false;
  initializes = 0;
  deinitializes = 0;
  srcs: string[] = [];
  private srcValue = "";
  private readonly listeners = new Map<string, Set<() => void>>();

  get src(): string {
    return this.srcValue;
  }

  set src(value: string) {
    this.srcValue = value;
    this.srcs.push(value);
  }

  get listenerCount(): number {
    let count = 0;
    for (const set of this.listeners.values()) count += set.size;
    return count;
  }

  initialize(): Promise<void> {
    this.initializes += 1;
    return Promise.resolve();
  }

  deinitialize(): Promise<void> {
    this.deinitializes += 1;
    return Promise.resolve();
  }

  pause(): void {
    this.paused = true;
  }

  play(): void {}

  addEventListener(type: string, listener: () => void): void {
    let set = this.listeners.get(type);
    if (set === undefined) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: () => void): void {
    const set = this.listeners.get(type);
    if (set !== undefined) set.delete(listener);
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

// The playlist is never there, so the feed stops at once; the player keeps whatever the controller set up for it.
const fetchFails: FeederFetch = async () => ({
  ok: false,
  status: 404,
  text: () => Promise.resolve(""),
  arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
});

function setup(reusePlayer = false) {
  const players: FakePlayer[] = [];
  const revoked: string[] = [];
  const errors: PlayerErrorKind[] = [];
  let objectUrls = 0;
  const platform: PlayerPlatform<FakePlayer> = {
    createPlayer: () => {
      const player = new FakePlayer();
      players.push(player);
      return player;
    },
    createMediaSource: () => new FakeMediaSource(),
    createObjectUrl: () => {
      objectUrls += 1;
      return `blob:test-${objectUrls}`;
    },
    revokeObjectUrl: (url) => {
      revoked.push(url);
    },
  };
  const controller = new PlayerController<FakePlayer>({
    platform,
    sleep: () => Promise.resolve(),
    onPlayer: () => undefined,
    onError: (kind) => errors.push(kind),
    attachDelayMs: 0,
    reusePlayer,
  });
  const target: Extract<PlaybackTarget, { kind: "hlsMse" }> = {
    kind: "hlsMse",
    playlistUrl: "http://test.invalid/s/media.m3u8",
    headers: {},
    fetch: fetchFails,
    sourceBufferType: 'video/mp4; codecs="avc1.4d401e"',
    startOffsetMs: 0,
  };
  return { controller, target, players, revoked, errors };
}

const settle = () => new Promise<void>((r) => setTimeout(r, 20));

describe("PlayerController player reuse", () => {
  it("keeps one player across two tunes, giving each its own source and listeners", async () => {
    const t = setup(true);
    t.controller.start(t.target);
    await settle();
    const afterFirst = t.players[0].listenerCount;

    t.controller.start(t.target);
    await settle();

    expect(t.players.length).toBe(1);
    const player = t.players[0];
    expect(player.initializes).toBe(1);
    expect(player.deinitializes).toBe(0);
    expect(player.srcs).toEqual(["blob:test-1", "blob:test-2"]);
    expect(t.revoked).toEqual(["blob:test-1"]);
    expect(player.listenerCount).toBe(afterFirst);
  });

  it("releases the kept player fully on stop, deinitializing it once", async () => {
    const t = setup(true);
    t.controller.start(t.target);
    await settle();
    t.controller.start(t.target);
    await settle();

    await t.controller.stop();

    expect(t.players.length).toBe(1);
    expect(t.players[0].deinitializes).toBe(1);
    expect(t.revoked).toEqual(["blob:test-1", "blob:test-2"]);
  });

  it("makes a new player for a tune that follows a stop", async () => {
    const t = setup(true);
    t.controller.start(t.target);
    await settle();
    await t.controller.stop();

    t.controller.start(t.target);
    await settle();

    expect(t.players.length).toBe(2);
  });

  it("makes a new player for every tune when reuse is off", async () => {
    const t = setup();
    t.controller.start(t.target);
    await settle();
    t.controller.start(t.target);
    await settle();

    expect(t.players.length).toBe(2);
  });
});

describe("PlayerController reuse while the first player is still initializing (#124)", () => {
  it("releases the half-made player instead of keeping a second one beside it", async () => {
    let resolveInit: () => void = () => undefined;
    const made: { deinits: number }[] = [];
    const platform = {
      createPlayer: () => {
        const record = { deinits: 0 };
        made.push(record);
        const first = made.length === 1;
        return {
          currentTime: 0,
          buffered: { length: 0, end: () => 0 },
          src: "",
          initialize: () =>
            first
              ? new Promise<void>((r) => {
                  resolveInit = r;
                })
              : Promise.resolve(),
          deinitialize: () => {
            record.deinits += 1;
            return Promise.resolve();
          },
          pause: () => undefined,
          play: () => undefined,
          addEventListener: () => undefined,
        };
      },
      createMediaSource: () => ({
        readyState: "closed",
        addEventListener: () => undefined,
        addSourceBuffer: (): never => {
          throw new Error("never appends");
        },
        endOfStream: () => undefined,
      }),
      createObjectUrl: () => "blob:test",
    };
    const controller = new PlayerController({
      platform,
      sleep: () => Promise.resolve(),
      onPlayer: () => undefined,
      onError: () => undefined,
      attachDelayMs: 0,
      reusePlayer: true,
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
    await new Promise((r) => setTimeout(r, 10));
    controller.start(target);
    resolveInit();
    await new Promise((r) => setTimeout(r, 20));
    expect(made.length).toBe(2);
    expect(made[0].deinits).toBe(1);
    expect(made[1].deinits).toBe(0);
  });
});
