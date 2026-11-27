import type { PlaybackTarget } from "../playbackSource";
import {
  PlayerController,
  type PlayerErrorKind,
  type PlayerLike,
  type PlayerPlatform,
} from "./playerController";
import type { EngineFailure, StreamEngine } from "./streamEngine";

// The fakes here take the place of the platform's player and engine, the way playerController.test.ts's do: enough of
// the shapes to let `start` reach a current player, with a load a test can hold pending so the position stays unknown.
class FakePlayer implements PlayerLike {
  currentTime = 0;
  buffered = { length: 0, end: () => 0 };
  paused = false;
  plays = 0;

  initialize(): Promise<void> {
    return Promise.resolve();
  }

  deinitialize(): Promise<void> {
    return Promise.resolve();
  }

  pause(): void {
    this.paused = true;
  }

  play(): void {
    this.plays += 1;
  }

  addEventListener(_type: string, _listener: () => void): void {}
}

interface LoadConfig {
  gate: Promise<void> | null;
}

class FakeEngine implements StreamEngine {
  private readonly listeners: Array<(failure: EngineFailure) => void> = [];

  constructor(private readonly config: LoadConfig) {}

  async load(_startSeconds: number): Promise<EngineFailure | null> {
    if (this.config.gate !== null) await this.config.gate;
    return null;
  }

  onError(listener: (failure: EngineFailure) => void): void {
    this.listeners.push(listener);
  }

  destroy(): Promise<void> {
    return Promise.resolve();
  }
}

type Target = Extract<PlaybackTarget, { kind: "hlsMse" }>;

function setup() {
  const players: FakePlayer[] = [];
  const errors: PlayerErrorKind[] = [];
  const config: LoadConfig = { gate: null };
  const platform: PlayerPlatform<FakePlayer> = {
    createPlayer: () => {
      const player = new FakePlayer();
      players.push(player);
      return player;
    },
    createEngine: (_player, _source) => new FakeEngine(config),
  };
  const controller = new PlayerController<FakePlayer>({
    platform,
    sleep: () => Promise.resolve(),
    onPlayer: () => undefined,
    onError: (kind) => errors.push(kind),
    attachDelayMs: 0,
  });
  const target: Target = {
    kind: "hlsMse",
    playlistUrl: "http://test.invalid/s/media.m3u8",
    headers: {},
    fetch: async () => {
      throw new Error("the controller must not fetch");
    },
    startOffsetMs: 0,
    route: "transcode",
  };
  return {
    controller,
    target,
    players,
    errors,
    holdLoad: () => {
      let release!: () => void;
      config.gate = new Promise<void>((resolve) => (release = resolve));
      return release;
    },
  };
}

const settle = () => new Promise<void>((r) => setTimeout(r, 20));

describe("PlayerController transport controls", () => {
  it("does nothing and answers null before a start", () => {
    const t = setup();
    expect(t.controller.positionMs()).toBeNull();
    t.controller.pause();
    t.controller.resume();
    expect(t.players).toEqual([]);
  });

  it("pauses and plays on the current player; no position before the load resolves", async () => {
    const t = setup();
    const releaseLoad = t.holdLoad();
    t.controller.start(t.target);
    await settle();
    const player = t.players[0];
    player.currentTime = 12.3456;
    // This fake load is still pending, so the start jump is never made (#132).
    expect(t.controller.positionMs()).toBeNull();
    t.controller.pause();
    expect(player.paused).toBe(true);
    const before = player.plays;
    t.controller.resume();
    expect(player.plays).toBe(before + 1);
    releaseLoad();
    await settle();
  });

  it("answers null when the player's position is not a finite number", async () => {
    const t = setup();
    t.controller.start(t.target);
    await settle();
    t.players[0].currentTime = Number.NaN;
    expect(t.controller.positionMs()).toBeNull();
  });
});
