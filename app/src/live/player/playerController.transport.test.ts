import type { FeederFetch } from "./hlsFeeder";
import {
  PlayerController,
  type MediaSourceLike,
  type PlayerErrorKind,
  type PlayerLike,
  type PlayerPlatform,
} from "./playerController";
import type { PlaybackTarget } from "../playbackSource";

// The fakes here take the place of the platform's player and media source, the way playerController.test.ts's do: enough
// of the shapes to let `start` reach a current player, with the feed failing at once so nothing else happens.
class FakePlayer implements PlayerLike {
  currentTime = 0;
  buffered = { length: 0, end: () => 0 };
  paused = false;
  plays = 0;
  src = "";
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

function setup() {
  const players: FakePlayer[] = [];
  const errors: PlayerErrorKind[] = [];
  const platform: PlayerPlatform<FakePlayer> = {
    createPlayer: () => {
      const player = new FakePlayer();
      players.push(player);
      return player;
    },
    createMediaSource: () => new FakeMediaSource(),
    createObjectUrl: () => "blob:test",
  };
  const controller = new PlayerController<FakePlayer>({
    platform,
    sleep: () => Promise.resolve(),
    onPlayer: () => undefined,
    onError: (kind) => errors.push(kind),
    attachDelayMs: 0,
  });
  const target: Extract<PlaybackTarget, { kind: "hlsMse" }> = {
    kind: "hlsMse",
    playlistUrl: "http://test.invalid/s/media.m3u8",
    headers: {},
    fetch: fetchFails,
    sourceBufferType: 'video/mp4; codecs="avc1.4d401e"',
    startOffsetMs: 0,
  };
  return { controller, target, players, errors };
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

  it("pauses and plays on the current player; no position before its start jump", async () => {
    const t = setup();
    t.controller.start(t.target);
    await settle();
    const player = t.players[0];
    player.currentTime = 12.3456;
    // This fake feed never delivers a segment, so the start jump is never made (#132).
    expect(t.controller.positionMs()).toBeNull();
    t.controller.pause();
    expect(player.paused).toBe(true);
    const before = player.plays;
    t.controller.resume();
    expect(player.plays).toBe(before + 1);
  });

  it("answers null when the player's position is not a finite number", async () => {
    const t = setup();
    t.controller.start(t.target);
    await settle();
    t.players[0].currentTime = Number.NaN;
    expect(t.controller.positionMs()).toBeNull();
  });
});
