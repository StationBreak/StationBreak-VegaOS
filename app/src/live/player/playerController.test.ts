import type { PlaybackTarget } from "../playbackSource";
import {
  PlayerController,
  type PlayerErrorKind,
  type PlayerLike,
  type PlayerPlatform,
} from "./playerController";
import type { EngineFailure, StreamEngine } from "./streamEngine";

const URL_ = "http://test.invalid/s/media.m3u8";

type Log = string[];

type Target = Extract<PlaybackTarget, { kind: "hlsMse" }>;

// The knobs the fakes read: which player calls fail, and the promises a test holds to keep `initialize` or a load
// pending while it does something else.
interface FakeConfig {
  failInit: boolean;
  failDeinit: boolean;
  initGate: Promise<void> | null;
  loadResult: EngineFailure | null;
  loadGate: Promise<void> | null;
  destroyGate: Promise<void> | null;
}

class FakePlayer implements PlayerLike {
  currentTime = 0;
  buffered = { length: 0, end: () => 0 };
  plays = 0;
  private readonly listeners = new Map<string, (() => void)[]>();

  constructor(
    readonly id: number,
    private readonly log: Log,
    private readonly config: FakeConfig,
  ) {}

  async initialize(): Promise<void> {
    this.log.push(`p${this.id}.initialize`);
    if (this.config.initGate !== null) await this.config.initGate;
    if (this.config.failInit) throw new Error("boom http://x");
  }

  deinitializeSync(timeoutInMs: number): void {
    this.log.push(`p${this.id}.deinitializeSync ${timeoutInMs}`);
  }

  async deinitialize(): Promise<void> {
    this.log.push(`p${this.id}.deinitialize`);
    if (this.config.failDeinit) throw new Error("boom");
  }

  pause(): void {
    this.log.push(`p${this.id}.pause`);
  }

  setSurfaceHandle(handle: string): void {
    this.log.push(`p${this.id}.setSurface ${handle}`);
  }

  clearSurfaceHandle(handle: string): void {
    this.log.push(`p${this.id}.clearSurface ${handle}`);
  }

  play(): void {
    this.plays += 1;
    this.log.push(`p${this.id}.play`);
  }

  addEventListener(type: string, listener: () => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  removeEventListener(type: string, listener: () => void): void {
    this.log.push(`p${this.id}.removeListener`);
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter((l) => l !== listener),
    );
  }

  emit(type: string): void {
    this.listeners.get(type)?.forEach((listener) => listener());
  }

  listenerCount(): number {
    let total = 0;
    for (const list of this.listeners.values()) total += list.length;
    return total;
  }
}

class FakeEngine implements StreamEngine {
  private readonly listeners: Array<(failure: EngineFailure) => void> = [];

  constructor(
    readonly id: number,
    private readonly log: Log,
    private readonly config: FakeConfig,
  ) {}

  async load(startSeconds: number): Promise<EngineFailure | null> {
    this.log.push(`e${this.id}.load ${startSeconds}`);
    if (this.config.loadGate !== null) await this.config.loadGate;
    return this.config.loadResult;
  }

  onError(listener: (failure: EngineFailure) => void): void {
    this.listeners.push(listener);
  }

  private destroying: Promise<void> | null = null;

  /** As the real engine: one teardown, the same promise for every caller; only the first call is logged. */
  destroy(): Promise<void> {
    if (this.destroying !== null) return this.destroying;
    this.log.push(`e${this.id}.destroy`);
    const gate = this.config.destroyGate;
    this.destroying = (async () => {
      if (gate !== null) await gate;
      this.log.push(`e${this.id}.destroyed`);
    })();
    return this.destroying;
  }

  /** Fires the engine's failure listeners, as the engine does when the stream fails after a load. */
  fail(failure: EngineFailure): void {
    for (const listener of this.listeners) listener(failure);
  }
}

function setup(
  options: {
    failInit?: boolean;
    failDeinit?: boolean;
    loadFailure?: EngineFailure | null;
    playTimeoutMs?: number;
    /** The first tune's own limit and claim (Fire's COLD_PLAYING_TIMEOUT). */
    coldPlay?: { timeoutMs: number; claim: () => boolean };
    /** The screen's `onPlaying` throws, as a UI handler could. */
    playingThrows?: boolean;
    releaseSettleMs?: number;
    /** Absent from the deps when null; true when not given. */
    reusePlayer?: boolean | null;
    /** The alive trace's period in ms (a seam); absent: the controller's own. */
    aliveMs?: number;
    /** Gives the controller the first-position handler (debug builds); "throws": one that throws. */
    debugPosition?: boolean | "throws";
    /** The reuse-across-tunes switch (`reuseAcrossTunes`); absent: off. */
    reuseAcrossTunes?: boolean;
    onEnded?: () => void;
    tickExtras?: () => { st: number; tn: number; gd: number };
    onFrameSignals?: (s: {
      playCalledAt: number;
      playing: number | null;
      update: number | null;
      frames: number | null;
      counter: boolean;
    }) => void;
    frameRepeatMs?: number;
    framePollMs?: number;
  } = {},
) {
  const log: Log = [];
  const sleeps: number[] = [];
  let settleGate: Promise<void> | null = null;
  const players: FakePlayer[] = [];
  const engines: FakeEngine[] = [];
  const drawn: (FakePlayer | null)[] = [];
  const errors: PlayerErrorKind[] = [];
  const statuses: (number | undefined)[] = [];
  const focus: string[] = [];
  let plays = 0;
  let seeks = 0;
  let misses = 0;
  const landed: number[] = [];
  let engineThrows = false;
  const config: FakeConfig = {
    failInit: options.failInit ?? false,
    failDeinit: options.failDeinit ?? false,
    initGate: null,
    loadResult: options.loadFailure ?? null,
    loadGate: null,
    destroyGate: null,
  };
  const platform: PlayerPlatform<FakePlayer> = {
    createPlayer: () => {
      const player = new FakePlayer(players.length + 1, log, config);
      players.push(player);
      return player;
    },
    createEngine: (player, _source) => {
      log.push(`p${player.id}.engine`);
      if (engineThrows)
        throw new Error("boom https://a.example/x?api_key=SECRET");
      const engine = new FakeEngine(engines.length + 1, log, config);
      engines.push(engine);
      return engine;
    },
  };
  const controller = new PlayerController<FakePlayer>({
    platform,
    sleep: (ms) => {
      sleeps.push(ms);
      return settleGate ?? Promise.resolve();
    },
    onPlayer: (player) => {
      drawn.push(player);
      log.push(player === null ? "onPlayer null" : `onPlayer p${player.id}`);
    },
    onError: (kind, httpStatus) => {
      errors.push(kind);
      statuses.push(httpStatus);
    },
    onAudioFocus: (event) => focus.push(event),
    onPlaying: () => {
      plays += 1;
      if (options.playingThrows === true) throw new Error("synthetic");
    },
    onSeeked: () => {
      seeks += 1;
    },
    onLandingMiss: () => {
      misses += 1;
    },
    onFirstPosition:
      options.debugPosition === undefined
        ? undefined
        : (positionMs) => {
            landed.push(positionMs);
            if (options.debugPosition === "throws")
              throw new Error("synthetic");
          },
    aliveMs: options.aliveMs,
    reuseAcrossTunes: options.reuseAcrossTunes,
    onEnded: options.onEnded,
    tickExtras: options.tickExtras,
    onFrameSignals: options.onFrameSignals,
    frameRepeatMs: options.frameRepeatMs,
    framePollMs: options.framePollMs,
    playTimeoutMs: options.playTimeoutMs,
    coldPlay: options.coldPlay,
    releaseSettleMs: options.releaseSettleMs,
    reusePlayer:
      options.reusePlayer === null ? undefined : (options.reusePlayer ?? true),
  });
  const target = (startOffsetMs = 0): Target => ({
    kind: "hlsMse",
    playlistUrl: URL_,
    headers: {},
    fetch: async () => {
      throw new Error("the controller must not fetch");
    },
    startOffsetMs,
    route: "transcode",
  });
  return {
    controller,
    sleeps,
    target,
    log,
    players,
    engines,
    drawn,
    errors,
    statuses,
    focus,
    plays: () => plays,
    misses: () => misses,
    seeks: () => seeks,
    landed,
    failNextLoads: (failure: EngineFailure | null) => {
      config.loadResult = failure;
    },
    breakEngine: (broken: boolean) => {
      engineThrows = broken;
    },
    holdDestroy: () => {
      let release!: () => void;
      config.destroyGate = new Promise<void>((resolve) => (release = resolve));
      return release;
    },
    holdLoad: () => {
      let release!: () => void;
      config.loadGate = new Promise<void>((resolve) => (release = resolve));
      return release;
    },
    holdInit: () => {
      let release!: () => void;
      config.initGate = new Promise<void>((resolve) => (release = resolve));
      return release;
    },
    /** Holds every settle wait (the controller's `sleep`) until the returned function is called. */
    holdSettle: () => {
      let release!: () => void;
      settleGate = new Promise<void>((resolve) => (release = resolve));
      return release;
    },
  };
}

const settle = () => new Promise<void>((r) => setTimeout(r, 20));

describe("PlayerController: a stop while the next stream is being asked for", () => {
  const firstTune = async (options: Parameters<typeof setup>[0] = {}) => {
    const t = setup(options);
    t.controller.attachSurface("h1");
    t.controller.start(t.target(0));
    await settle();
    return t;
  };

  it("lets the player go at once, before any next stream is started, and the next stream gets a new player", async () => {
    const t = await firstTune();
    await t.controller.stop();
    // Released in full already, with nothing yet asked to play.
    expect(t.log).toContain("e1.destroy");
    expect(t.log).toContain("p1.deinitialize");
    expect(t.log).toContain("p1.clearSurface h1");
    expect(t.drawn[t.drawn.length - 1]).toBeNull();
    expect(t.players).toHaveLength(1);
    t.controller.start(t.target(0));
    await settle();
    expect(t.players).toHaveLength(2);
    expect(t.log).toContain("p2.setSurface h1");
    // The old player was freed before the new one was made.
    expect(t.log.indexOf("p1.deinitialize")).toBeLessThan(
      t.log.indexOf("p2.initialize"),
    );
  });

  it("the settle wait runs during the ask, and the next start does not wait for it twice", async () => {
    const t = await firstTune({ releaseSettleMs: 500 });
    await t.controller.stop();
    expect(t.sleeps).toEqual([500]);
    t.controller.start(t.target(0));
    await settle();
    expect(t.sleeps).toEqual([500]);
  });

  it("a next stream that is asked while the release is still running waits for it, and plays", async () => {
    const t = await firstTune();
    const release = t.holdDestroy();
    const stopped = t.controller.stop();
    t.controller.start(t.target(0));
    await settle();
    expect(t.players).toHaveLength(1);
    release();
    await stopped;
    await settle();
    expect(t.players).toHaveLength(2);
    expect(t.log).toContain("e2.load 0");
  });

  it("a tune given up while the release runs plays nothing, and the player stays released", async () => {
    const t = await firstTune();
    const release = t.holdDestroy();
    const early = t.controller.stop();
    t.controller.start(t.target(0));
    const stopped = t.controller.stop();
    release();
    await early;
    await stopped;
    await settle();
    expect(t.players).toHaveLength(1);
    expect(t.errors).toEqual([]);
  });

  it("a stop before any start, then a start: no player was made for the stop, and the start makes the one", async () => {
    const t = setup();
    await t.controller.stop();
    expect(t.players).toHaveLength(0);
    expect(t.drawn).toEqual([]);
    t.controller.start(t.target(0));
    await settle();
    expect(t.players).toHaveLength(1);
    expect(t.log).toContain("e1.load 0");
  });

  it("a stop and then a keepPlayer start builds a new player: the reuse is refused as not-initialised", async () => {
    const traces: string[] = [];
    const spy = jest.spyOn(console, "log").mockImplementation((...a) => {
      traces.push(a.map(String).join(" "));
    });
    try {
      const t = await firstTune();
      await t.controller.stop();
      t.controller.start(t.target(0), { keepPlayer: true });
      await settle();
      expect(t.players).toHaveLength(2);
      expect(traces.filter((l) => l.includes("play:reuserefused"))).toEqual([
        "[sb-debug] play:reuserefused kind=not-initialised",
      ]);
    } finally {
      spy.mockRestore();
    }
  });

  it("A, then B, then A again while the first release runs: one new player, and it plays A", async () => {
    const t = await firstTune();
    const release = t.holdDestroy();
    const first = t.controller.stop();
    t.controller.start(t.target(1000));
    const second = t.controller.stop();
    t.controller.start(t.target(2000));
    release();
    await first;
    await second;
    await settle();
    expect(t.players).toHaveLength(2);
    expect(t.engines).toHaveLength(2);
    expect(t.log).toContain("e2.load 2");
    expect(t.log).not.toContain("e2.load 1");
  });

  it("repeating it, as a second ask does, changes nothing", async () => {
    const t = await firstTune();
    await t.controller.stop();
    await t.controller.stop();
    expect(t.log.filter((l) => l === "p1.deinitialize")).toHaveLength(1);
  });

  it("a media key in the gap does nothing: there is no player to pause or resume", async () => {
    const t = await firstTune();
    const plays = t.players[0].plays;
    await t.controller.stop();
    t.controller.pause();
    t.controller.resume();
    expect(t.players[0].plays).toBe(plays);
    expect(t.controller.positionMs()).toBeNull();
  });
});

describe("PlayerController: the fallback reuses the player", () => {
  const firstTune = async () => {
    const t = setup();
    t.controller.attachSurface("h1");
    t.controller.start(t.target(0));
    await settle();
    return t;
  };

  it("replaces only the engine: the player stays initialized, keeps its surface, and plays again", async () => {
    const t = await firstTune();
    const listeners = t.players[0].listenerCount();
    t.controller.dropEngine();
    t.controller.start(t.target(7000), { keepPlayer: true });
    await settle();
    expect(t.players).toHaveLength(1);
    expect(t.log.filter((l) => l === "p1.initialize")).toHaveLength(1);
    expect(t.log).not.toContain("p1.deinitialize");
    // The surface was given once, before the first load, and is still held: no clear, no second set.
    expect(t.log.filter((l) => l.startsWith("p1.setSurface"))).toEqual([
      "p1.setSurface h1",
    ]);
    expect(t.log.some((l) => l.includes("clearSurface"))).toBe(false);
    expect(t.log.indexOf("p1.setSurface h1")).toBeLessThan(
      t.log.indexOf("e1.load 0"),
    );
    // The old engine is gone before the new one loads, at the new offset, and the player plays again.
    expect(t.log.indexOf("e1.destroyed")).toBeLessThan(
      t.log.indexOf("e2.load 7"),
    );
    expect(t.log.filter((l) => l === "p1.play")).toHaveLength(2);
    // The first tune's listeners were taken back: no leak.
    expect(t.players[0].listenerCount()).toBe(listeners);
    t.players[0].emit("playing");
    expect(t.plays()).toBe(1);
  });

  it("never lets the player go to the screen as null in between", async () => {
    const t = await firstTune();
    t.controller.dropEngine();
    t.controller.start(t.target(0), { keepPlayer: true });
    await settle();
    expect(t.drawn).toEqual([t.players[0]]);
  });

  it("starts tearing the old engine down at once, without waiting for the next tune", async () => {
    const t = await firstTune();
    const release = t.holdDestroy();
    t.controller.dropEngine();
    await settle();
    expect(t.log).toContain("e1.destroy");
    // The next tune (its describe answered) waits for the teardown, and loads when it is done.
    t.controller.start(t.target(0), { keepPlayer: true });
    await settle();
    expect(t.engines).toHaveLength(1);
    release();
    await settle();
    expect(t.log).toContain("e2.load 0");
  });

  it("a tune given up while the engine is still being torn down never loads, and the player is released", async () => {
    const t = await firstTune();
    const release = t.holdDestroy();
    t.controller.dropEngine();
    t.controller.start(t.target(0), { keepPlayer: true });
    const stopped = t.controller.stop();
    release();
    await stopped;
    await settle();
    expect(t.engines).toHaveLength(1);
    expect(t.log).toContain("p1.deinitialize");
    expect(t.drawn[t.drawn.length - 1]).toBeNull();
    expect(t.errors).toEqual([]);
  });

  it("a different tune started while the engine is being torn down gets a new player, and the old one is released in full", async () => {
    const t = await firstTune();
    const release = t.holdDestroy();
    t.controller.dropEngine();
    t.controller.start(t.target(0));
    release();
    await settle();
    expect(t.log).toContain("p1.deinitialize");
    expect(t.log).toContain("p1.clearSurface h1");
    expect(t.players).toHaveLength(2);
    expect(t.log).toContain("p2.setSurface h1");
  });

  it("the player is not kept once it reported an error: a new one is made and the old one released in full", async () => {
    const t = await firstTune();
    t.players[0].emit("error");
    expect(t.errors).toEqual(["player"]);
    t.controller.dropEngine();
    t.controller.start(t.target(0), { keepPlayer: true });
    await settle();
    expect(t.players).toHaveLength(2);
    expect(t.log).toContain("p1.deinitialize");
    expect(t.log).toContain("p2.setSurface h1");
  });

  it("a player that has already failed is released in full at the drop, not when the next stream comes: the settle runs during the describe", async () => {
    const traces: string[] = [];
    const spy = jest.spyOn(console, "log").mockImplementation((...a) => {
      traces.push(a.map(String).join(" "));
    });
    try {
      const t = setup({ releaseSettleMs: 500 });
      t.controller.attachSurface("h1");
      t.controller.start(t.target(0));
      await settle();
      t.players[0].emit("error");
      t.controller.dropEngine();
      await settle();
      // Nothing asked to play yet, and the player is already gone, settle included.
      expect(t.log).toContain("p1.deinitialize");
      expect(t.log).toContain("p1.clearSurface h1");
      expect(t.drawn[t.drawn.length - 1]).toBeNull();
      expect(t.sleeps).toEqual([500]);
      expect(t.players).toHaveLength(1);
      t.controller.start(t.target(0), { keepPlayer: true });
      await settle();
      expect(t.players).toHaveLength(2);
      expect(t.log.indexOf("p1.deinitialize")).toBeLessThan(
        t.log.indexOf("p2.initialize"),
      );
      // The next start does not wait again.
      expect(t.sleeps).toEqual([500]);
      // The refusal still says why: the player had failed.
      expect(traces.filter((l) => l.includes("play:reuserefused"))).toEqual([
        "[sb-debug] play:reuserefused kind=failed",
      ]);
    } finally {
      spy.mockRestore();
    }
  });

  it("playerFailed is reset when the next player is created, not by a stop or the error: after a good tune the player is kept", async () => {
    const traces: string[] = [];
    const spy = jest.spyOn(console, "log").mockImplementation((...a) => {
      traces.push(a.map(String).join(" "));
    });
    try {
      const t = await firstTune();
      t.players[0].emit("error");
      // A stop does not clear it: the next keepPlayer start is still refused as failed.
      await t.controller.stop();
      t.controller.start(t.target(0), { keepPlayer: true });
      await settle();
      expect(traces.filter((l) => l.includes("play:reuserefused"))).toEqual([
        "[sb-debug] play:reuserefused kind=failed",
      ]);
      // That start made a new player, which clears it: a drop and a keep now reuse it.
      expect(t.players).toHaveLength(2);
      t.controller.dropEngine();
      t.controller.start(t.target(0), { keepPlayer: true });
      await settle();
      expect(t.players).toHaveLength(2);
      expect(traces.filter((l) => l.includes("play:reuse "))).toEqual([]);
      expect(traces.filter((l) => l.endsWith("play:reuse"))).toHaveLength(1);
      expect(
        traces.filter((l) => l.includes("play:reuserefused")),
      ).toHaveLength(1);
    } finally {
      spy.mockRestore();
    }
  });

  it("the early release happens once: a second dropEngine, and a stop after it, release nothing more and wait no more", async () => {
    const t = setup({ releaseSettleMs: 500 });
    t.controller.attachSurface("h1");
    t.controller.start(t.target(0));
    await settle();
    t.players[0].emit("error");
    t.controller.dropEngine();
    t.controller.dropEngine();
    await settle();
    // A stop on a controller whose player is already gone is a no-op.
    await t.controller.stop();
    expect(t.log.filter((l) => l === "p1.deinitialize")).toHaveLength(1);
    expect(t.log.filter((l) => l === "p1.clearSurface h1")).toHaveLength(1);
    expect(t.log.filter((l) => l === "e1.destroy")).toHaveLength(1);
    expect(t.sleeps).toEqual([500]);
  });

  it("a player whose play() threw is released early too", async () => {
    const spy = jest
      .spyOn(FakePlayer.prototype, "play")
      .mockImplementation(() => {
        throw new Error("synthetic");
      });
    try {
      const t = setup({ releaseSettleMs: 500 });
      t.controller.start(t.target(0));
      await settle();
      expect(t.errors).toEqual(["player"]);
      spy.mockRestore();
      t.controller.dropEngine();
      await settle();
      expect(t.log).toContain("p1.deinitialize");
      expect(t.sleeps).toEqual([500]);
      expect(t.players).toHaveLength(1);
    } finally {
      spy.mockRestore();
    }
  });

  it("a start that arrives mid-settle waits only for the rest of it: the new player is made after the settle ends", async () => {
    const t = setup({ releaseSettleMs: 500 });
    t.controller.start(t.target(0));
    await settle();
    t.players[0].emit("error");
    const endSettle = t.holdSettle();
    t.controller.dropEngine();
    await settle();
    expect(t.log).toContain("p1.deinitialize");
    t.controller.start(t.target(0), { keepPlayer: true });
    await settle();
    expect(t.players).toHaveLength(1);
    endSettle();
    await settle();
    expect(t.players).toHaveLength(2);
    expect(t.sleeps).toEqual([500]);
  });

  it("a stop while a failed player's early release runs plays nothing", async () => {
    const t = await firstTune();
    t.players[0].emit("error");
    const release = t.holdDestroy();
    t.controller.dropEngine();
    t.controller.start(t.target(0), { keepPlayer: true });
    const stopped = t.controller.stop();
    release();
    await stopped;
    await settle();
    expect(t.players).toHaveLength(1);
    expect(t.log).toContain("p1.deinitialize");
  });

  it("a player that has not failed is still kept at the drop (nothing is released before the next stream)", async () => {
    const t = await firstTune();
    t.controller.dropEngine();
    await settle();
    expect(t.log).not.toContain("p1.deinitialize");
    expect(t.drawn).not.toContain(null);
  });

  it("the player is not kept once its play() threw", async () => {
    const spy = jest
      .spyOn(FakePlayer.prototype, "play")
      .mockImplementation(() => {
        throw new Error("synthetic");
      });
    try {
      const t = setup();
      t.controller.start(t.target(0));
      await settle();
      expect(t.errors).toEqual(["player"]);
      spy.mockRestore();
      t.controller.dropEngine();
      t.controller.start(t.target(0), { keepPlayer: true });
      await settle();
      expect(t.players).toHaveLength(2);
      expect(t.log).toContain("p1.deinitialize");
    } finally {
      spy.mockRestore();
    }
  });

  it("with reusePlayer false, dropEngine is a stop and keepPlayer is refused: the full release and a new player", async () => {
    const t = setup({ reusePlayer: false });
    t.controller.attachSurface("h1");
    t.controller.start(t.target(0));
    await settle();
    t.controller.dropEngine();
    t.controller.start(t.target(0), { keepPlayer: true });
    await settle();
    expect(t.players).toHaveLength(2);
    expect(t.log).toContain("p1.deinitialize");
    expect(t.log).toContain("p1.clearSurface h1");
    expect(t.drawn).toContain(null);
  });

  it("the settle wait follows a full release only, not a reuse", async () => {
    const reused = setup({ releaseSettleMs: 500 });
    reused.controller.start(reused.target(0));
    await settle();
    reused.controller.dropEngine();
    reused.controller.start(reused.target(0), { keepPlayer: true });
    await settle();
    expect(reused.sleeps).toEqual([]);
    const full = setup({ releaseSettleMs: 500 });
    full.controller.start(full.target(0));
    await settle();
    full.controller.start(full.target(0));
    await settle();
    expect(full.sleeps).toEqual([500]);
  });

  it("resume in the gap, between dropEngine and the next stream, does not play the engine-less player", async () => {
    const t = await firstTune();
    const plays = t.players[0].plays;
    t.controller.dropEngine();
    await settle();
    t.controller.resume();
    expect(t.players[0].plays).toBe(plays);
    t.controller.start(t.target(0), { keepPlayer: true });
    await settle();
    t.controller.resume();
    expect(t.players[0].plays).toBeGreaterThan(plays);
  });

  it("dropEngine while the first load is still in flight (a copy that failed during it): that load ends, nothing is reported, the next stream plays on the same player", async () => {
    const t = setup();
    const releaseLoad = t.holdLoad();
    t.controller.start(t.target(0));
    await settle();
    expect(t.log).toContain("e1.load 0");
    t.controller.dropEngine();
    t.controller.start(t.target(0), { keepPlayer: true });
    releaseLoad();
    await settle();
    expect(t.log).toContain("e1.destroy");
    expect(t.log.filter((l) => l === "p1.play")).toHaveLength(1);
    expect(t.errors).toEqual([]);
    expect(t.players).toHaveLength(1);
    expect(t.log).toContain("e2.load 0");
  });

  it("a player is kept once: a second keepPlayer gets a new player, whatever the caller does", async () => {
    const t = await firstTune();
    t.controller.dropEngine();
    t.controller.start(t.target(0), { keepPlayer: true });
    await settle();
    expect(t.players).toHaveLength(1);
    t.controller.dropEngine();
    t.controller.start(t.target(0), { keepPlayer: true });
    await settle();
    expect(t.players).toHaveLength(2);
    expect(t.log).toContain("p1.deinitialize");
    // The new player is kept once in its turn.
    t.controller.dropEngine();
    t.controller.start(t.target(0), { keepPlayer: true });
    await settle();
    expect(t.players).toHaveLength(2);
  });

  it("an error the element reports while the engine is being torn down counts: the player is not kept", async () => {
    const t = await firstTune();
    const release = t.holdDestroy();
    t.controller.dropEngine();
    await settle();
    // The source is detached by the engine's teardown, and the element says so.
    t.players[0].emit("error");
    t.controller.start(t.target(0), { keepPlayer: true });
    release();
    await settle();
    expect(t.players).toHaveLength(2);
    expect(t.log).toContain("p1.deinitialize");
  });

  it("an error the element reports after dropEngine, in the gap, counts the same", async () => {
    const t = await firstTune();
    t.controller.dropEngine();
    await settle();
    t.players[0].emit("error");
    t.controller.start(t.target(0), { keepPlayer: true });
    await settle();
    expect(t.players).toHaveLength(2);
  });

  it("says why a reuse was refused, in fixed words, and says nothing when it is made", async () => {
    const traces: string[] = [];
    const spy = jest.spyOn(console, "log").mockImplementation((...a) => {
      traces.push(a.map(String).join(" "));
    });
    try {
      const t = await firstTune();
      t.controller.dropEngine();
      t.controller.start(t.target(0), { keepPlayer: true });
      await settle();
      expect(traces.filter((l) => l.includes("reuserefused"))).toEqual([]);
      t.controller.dropEngine();
      t.controller.start(t.target(0), { keepPlayer: true });
      await settle();
      t.players[1].emit("error");
      t.controller.dropEngine();
      t.controller.start(t.target(0), { keepPlayer: true });
      await settle();
      const off = setup({ reusePlayer: false });
      off.controller.start(off.target(0));
      await settle();
      off.controller.start(off.target(0), { keepPlayer: true });
      await settle();
      const none = setup();
      none.controller.start(none.target(0), { keepPlayer: true });
      await settle();
      expect(
        traces
          .filter((l) => l.includes("reuserefused"))
          .map((l) => l.replace("[sb-debug] play:reuserefused kind=", "")),
      ).toEqual(["already-reused", "failed", "switch-off", "not-initialised"]);
    } finally {
      spy.mockRestore();
    }
  });

  it("stop() takes the player's own error listener back too: none is left", async () => {
    const t = await firstTune();
    expect(t.players[0].listenerCount()).toBeGreaterThan(0);
    await t.controller.stop();
    expect(t.players[0].listenerCount()).toBe(0);
  });

  it("an error emitted after release() does not mark the next player", async () => {
    const t = await firstTune();
    const old = t.players[0];
    await t.controller.stop();
    t.controller.start(t.target(0));
    await settle();
    old.emit("error");
    t.controller.dropEngine();
    t.controller.start(t.target(0), { keepPlayer: true });
    await settle();
    expect(t.players).toHaveLength(2);
    expect(t.log).not.toContain("p2.deinitialize");
  });

  it("with no reusePlayer dep the controller does not reuse: it is the app that asks", async () => {
    const t = setup({ reusePlayer: null });
    t.controller.start(t.target(0));
    await settle();
    t.controller.dropEngine();
    t.controller.start(t.target(0), { keepPlayer: true });
    await settle();
    expect(t.players).toHaveLength(2);
    expect(t.log).toContain("p1.deinitialize");
  });

  it("a reuse asked of a controller with no player makes one, as a first tune does", async () => {
    const t = setup();
    t.controller.start(t.target(0), { keepPlayer: true });
    await settle();
    expect(t.players).toHaveLength(1);
    expect(t.log).toContain("e1.load 0");
  });

  it("a surface that arrives after the reuse went to the same player", async () => {
    const t = setup();
    t.controller.start(t.target(0));
    await settle();
    t.controller.dropEngine();
    t.controller.start(t.target(0), { keepPlayer: true });
    await settle();
    t.controller.attachSurface("late");
    expect(t.log).toContain("p1.setSurface late");
  });
});

describe("PlayerController", () => {
  it("loads as soon as the player is initialized: no wait for a surface (Amazon's Shaka sample loads right after initialize and setSurfaceHandle)", async () => {
    const t = setup();
    t.controller.start(t.target(0));
    await settle();
    expect(t.log).toContain("e1.load 0");
    expect(t.sleeps.length).toBe(0);
  });

  it("initializes, makes the engine, loads at the offset, then plays, in order", async () => {
    const t = setup();
    t.controller.start(t.target(5000));
    await settle();
    expect(t.log.indexOf("p1.initialize")).toBeLessThan(
      t.log.indexOf("p1.engine"),
    );
    expect(t.log.indexOf("p1.engine")).toBeLessThan(t.log.indexOf("e1.load 5"));
    expect(t.log.indexOf("e1.load 5")).toBeLessThan(t.log.indexOf("p1.play"));
    // onPlaying follows the player's own "playing" event, not the load.
    expect(t.plays()).toBe(0);
    t.players[0].emit("playing");
    expect(t.plays()).toBe(1);
  });

  it("has no position until the load resolves, then the player's position in whole ms", async () => {
    const t = setup();
    const releaseLoad = t.holdLoad();
    t.controller.start(t.target(5000));
    await settle();
    expect(t.controller.positionMs()).toBeNull();
    t.players[0].currentTime = 12.3456;
    expect(t.controller.positionMs()).toBeNull();
    releaseLoad();
    await settle();
    expect(t.controller.positionMs()).toBe(12346);
  });

  it("has no position while the player still reports one well short of the start it was loaded at (#125)", async () => {
    const t = setup();
    // As on the stick: loaded at 2492.3 s, the element says 0 for the first seconds, then the real position.
    t.controller.start(t.target(2_492_301));
    await settle();
    t.players[0].currentTime = 0;
    expect(t.controller.positionMs()).toBeNull();
    t.players[0].currentTime = 2490.5;
    expect(t.controller.positionMs()).toBe(2_490_500);
    t.players[0].currentTime = 2497;
    expect(t.controller.positionMs()).toBe(2_497_000);
  });

  it("has no position once the position is dropped, until the next tune's player is placed (#125)", async () => {
    const t = setup();
    t.controller.start(t.target(5000));
    await settle();
    t.players[0].currentTime = 12.3456;
    expect(t.controller.positionMs()).toBe(12346);

    // A seek or a tune is being described: the old player keeps playing and reports a position, which is not the viewer's.
    t.controller.dropPosition();
    expect(t.controller.positionMs()).toBeNull();
    t.players[0].currentTime = 14;
    expect(t.controller.positionMs()).toBeNull();

    t.controller.start(t.target(40_000));
    await settle();
    t.players[1].currentTime = 40.5;
    expect(t.controller.positionMs()).toBe(40_500);
  });

  it("has no position, and does not throw, when the player's position getter throws", async () => {
    const t = setup();
    t.controller.start(t.target(5000));
    await settle();
    Object.defineProperty(t.players[0], "currentTime", {
      configurable: true,
      get() {
        throw new TypeError("synthetic");
      },
    });
    expect(t.controller.positionMs()).toBeNull();
  });

  it("reports a load failure as its kind and does not play", async () => {
    const stream = setup({ loadFailure: { kind: "stream", code: 1001 } });
    stream.controller.start(stream.target());
    await settle();
    expect(stream.errors).toEqual(["stream"]);
    expect(stream.players[0].plays).toBe(0);

    const player = setup({ loadFailure: { kind: "player", code: 2000 } });
    player.controller.start(player.target());
    await settle();
    expect(player.errors).toEqual(["player"]);
    expect(player.players[0].plays).toBe(0);
  });

  it("reports an engine error after load as its kind, and nothing after a stop", async () => {
    const t = setup();
    t.controller.start(t.target());
    await settle();
    t.engines[0].fail({ kind: "stream", code: 1002 });
    expect(t.errors).toEqual(["stream"]);
    await t.controller.stop();
    t.engines[0].fail({ kind: "stream", code: 1003 });
    expect(t.errors).toEqual(["stream"]);
  });

  it("reports a player error event once, and a failed initialize as a player error with no engine", async () => {
    const t = setup();
    t.controller.start(t.target());
    await settle();
    t.players[0].emit("error");
    expect(t.errors).toEqual(["player"]);

    const failing = setup({ failInit: true });
    failing.controller.start(failing.target());
    await settle();
    expect(failing.errors).toEqual(["player"]);
    expect(failing.engines).toEqual([]);
    expect(failing.drawn).toEqual([]);
  });

  describe("audio focus (#199)", () => {
    it("reports the player's audiofocus events as paused, granted and lost, in order", async () => {
      const t = setup();
      t.controller.start(t.target());
      await settle();
      t.players[0].emit("audiofocuspaused");
      t.players[0].emit("audiofocusgranted");
      t.players[0].emit("audiofocuslost");
      expect(t.focus).toEqual(["paused", "granted", "lost"]);
    });

    it("takes the listeners back on stop and reports nothing after it", async () => {
      const t = setup();
      t.controller.start(t.target());
      await settle();
      const player = t.players[0];
      await t.controller.stop();
      expect(player.listenerCount()).toBe(0);
      player.emit("audiofocuslost");
      expect(t.focus).toEqual([]);
    });

    it("reports nothing from a player the next tune has replaced", async () => {
      const t = setup();
      t.controller.start(t.target());
      await settle();
      const old = t.players[0];
      t.controller.start(t.target());
      await settle();
      old.emit("audiofocuslost");
      expect(t.focus).toEqual([]);
      t.players[1].emit("audiofocuslost");
      expect(t.focus).toEqual(["lost"]);
    });

    it("an app that gives no handler still works", async () => {
      const t = setup();
      t.controller.start(t.target());
      await settle();
      expect(() => t.players[0].emit("audiofocuslost")).not.toThrow();
    });
  });

  it("on stop, removes the listeners, hides the player, pauses, destroys the engine, then deinitialises", async () => {
    const t = setup();
    t.controller.start(t.target());
    await settle();
    await t.controller.stop();
    const lastRemove = t.log.lastIndexOf("p1.removeListener");
    expect(lastRemove).toBeGreaterThan(-1);
    expect(lastRemove).toBeLessThan(t.log.indexOf("onPlayer null"));
    expect(t.log.indexOf("onPlayer null")).toBeLessThan(
      t.log.indexOf("p1.pause"),
    );
    expect(t.log.indexOf("p1.pause")).toBeLessThan(t.log.indexOf("e1.destroy"));
    expect(t.log.indexOf("e1.destroy")).toBeLessThan(
      t.log.indexOf("p1.deinitialize"),
    );
    expect(t.players[0].listenerCount()).toBe(0);
  });

  it("reports an engine that throws on creation as a player error, and keeps working after it", async () => {
    const t = setup();
    const printed: string[] = [];
    const spy = jest
      .spyOn(console, "log")
      .mockImplementation((...args: unknown[]) => {
        printed.push(args.map(String).join(" "));
      });
    t.breakEngine(true);
    t.controller.start(t.target());
    await settle();
    spy.mockRestore();
    expect(t.errors).toEqual(["player"]);
    // The thrown error's text (a URL with a key) is never printed; only its class is traced.
    expect(printed.join("\n")).not.toMatch(/SECRET|api_key|a\.example/);
    // The chain is not stuck: a stop releases that player, and the next tune plays.
    await t.controller.stop();
    expect(t.log).toContain("p1.deinitialize");
    t.breakEngine(false);
    t.controller.start(t.target());
    await settle();
    expect(t.log).toContain("e1.load 0");
    expect(t.errors).toEqual(["player"]);
  });

  it("destroys a loading engine as soon as stop is called, not when the chain reaches the stop", async () => {
    const t = setup();
    const release = t.holdLoad();
    t.controller.start(t.target());
    await settle();
    expect(t.log).toContain("e1.load 0");
    void t.controller.stop();
    // The load is still held, so the chain has not reached the stop's release yet.
    expect(t.log).toContain("e1.destroy");
    expect(t.log).not.toContain("p1.deinitialize");
    release();
    await settle();
    expect(t.log).toContain("p1.deinitialize");
  });

  it("deinitialises a player only after its engine's teardown has finished, even after an early interrupt", async () => {
    const t = setup();
    const releaseLoad = t.holdLoad();
    const releaseDestroy = t.holdDestroy();
    t.controller.start(t.target());
    await settle();
    const stopped = t.controller.stop();
    releaseLoad();
    await settle();
    // The interrupt began the teardown; release waits for the same one before it deinitialises.
    expect(t.log).toContain("e1.destroy");
    expect(t.log).not.toContain("p1.deinitialize");
    releaseDestroy();
    await stopped;
    expect(t.log.indexOf("e1.destroyed")).toBeLessThan(
      t.log.indexOf("p1.deinitialize"),
    );
  });

  it("does not destroy a playing tune's engine early: a stop releases it in the documented order", async () => {
    const t = setup();
    t.controller.start(t.target());
    await settle();
    t.log.length = 0;
    await t.controller.stop();
    expect(t.log.indexOf("p1.pause")).toBeLessThan(t.log.indexOf("e1.destroy"));
    expect(t.log.indexOf("e1.destroy")).toBeLessThan(
      t.log.indexOf("p1.deinitialize"),
    );
  });

  describe("a failure the engine already reported while its load was pending (an early report, a Shaka error event)", () => {
    const FAILURE = { kind: "stream", code: 1001, httpStatus: 500 } as const;

    it("is said once: the load's own failure for it is not said again", async () => {
      const t = setup({ loadFailure: FAILURE });
      const releaseLoad = t.holdLoad();
      t.controller.start(t.target());
      await settle();
      t.engines[0].fail(FAILURE);
      expect(t.errors).toEqual(["stream"]);
      releaseLoad();
      await settle();
      expect(t.errors).toEqual(["stream"]);
      expect(t.players[0].plays).toBe(0);
    });

    it("a load that then succeeds does not play the stream the engine already failed", async () => {
      const t = setup();
      const releaseLoad = t.holdLoad();
      t.controller.start(t.target());
      await settle();
      t.engines[0].fail(FAILURE);
      releaseLoad();
      await settle();
      expect(t.errors).toEqual(["stream"]);
      expect(t.players[0].plays).toBe(0);
    });

    // The `setup` stub for the screen's `onError` only records: it does not stop the tune or bump its generation, so the tune stays
    // live here and the stale check cannot be what keeps the second report away.
    it("the flag does not leak: a later tune whose load fails is said, and so is a fallback's new engine", async () => {
      const t = setup({ loadFailure: FAILURE });
      t.controller.start(t.target());
      await settle();
      expect(t.errors).toEqual(["stream"]);
      t.controller.start(t.target());
      await settle();
      expect(t.errors).toEqual(["stream", "stream"]);
      t.controller.dropEngine();
      t.controller.start(t.target(), { keepPlayer: true });
      await settle();
      expect(t.errors).toEqual(["stream", "stream", "stream"]);
    });

    it("a reported failure also ends the first-play timers, so a live tune cannot say a timeout as well", async () => {
      jest.useFakeTimers();
      try {
        const t = setup({ playTimeoutMs: 20_000 });
        const releaseLoad = t.holdLoad();
        t.controller.start(t.target());
        await jest.advanceTimersByTimeAsync(1);
        t.engines[0].fail(FAILURE);
        releaseLoad();
        await jest.advanceTimersByTimeAsync(1);
        await jest.advanceTimersByTimeAsync(25_000);
        expect(t.errors).toEqual(["stream"]);
      } finally {
        jest.useRealTimers();
      }
    });

    it("a load that fails with no earlier report is said, once, as before", async () => {
      const t = setup({ loadFailure: FAILURE });
      t.controller.start(t.target());
      await settle();
      expect(t.errors).toEqual(["stream"]);
      expect(t.statuses).toEqual([500]);
    });
  });

  it("destroys the engine on a stop while its load is pending, and reports nothing when it resolves", async () => {
    const t = setup({ loadFailure: { kind: "stream", code: 1001 } });
    const releaseLoad = t.holdLoad();
    t.controller.start(t.target());
    await settle();
    const stopped = t.controller.stop();
    releaseLoad();
    await stopped;
    await settle();
    expect(t.log).toContain("e1.destroy");
    expect(t.errors).toEqual([]);
    expect(t.players[0].plays).toBe(0);
  });

  it("releases the first player before it makes the second; only the second engine's load plays", async () => {
    const t = setup();
    const releaseLoad = t.holdLoad();
    t.controller.start(t.target());
    await settle();
    t.controller.start(t.target(4000));
    releaseLoad();
    await settle();
    expect(t.log.indexOf("e1.destroy")).toBeLessThan(
      t.log.indexOf("p2.initialize"),
    );
    expect(t.log).toContain("e2.load 4");
    expect(t.players[0].plays).toBe(0);
    expect(t.players[1].plays).toBe(1);
    expect(t.errors).toEqual([]);
  });

  it("releases a player whose initialize was overtaken by a stop, making no engine", async () => {
    const t = setup();
    const releaseInit = t.holdInit();
    t.controller.start(t.target());
    await settle();
    expect(t.players.length).toBe(1);
    const stopped = t.controller.stop();
    releaseInit();
    await stopped;
    await settle();
    expect(t.engines).toEqual([]);
    expect(t.log).toContain("p1.deinitialize");
  });

  it("survives a player that fails to release, and a second stop", async () => {
    const t = setup({ failDeinit: true });
    t.controller.start(t.target());
    await settle();
    await expect(t.controller.stop()).resolves.toBeUndefined();
    await expect(t.controller.stop()).resolves.toBeUndefined();
    expect(t.errors).toEqual([]);
  });
});

describe("the landing check (Fire's SeekCheck): judged when the picture plays", () => {
  /** The `[sb-debug] play:landing ...` lines printed while `run` runs. */
  async function landingLines(run: () => Promise<void>): Promise<string[]> {
    const printed: string[] = [];
    const spy = jest.spyOn(console, "log").mockImplementation((...args) => {
      printed.push(args.map(String).join(" "));
    });
    try {
      await run();
    } finally {
      spy.mockRestore();
    }
    return printed.filter((l) => l.includes("play:landing"));
  }

  it("says landed, with the error in ms, for a position within 2 s of the requested start, and calls nothing", async () => {
    const t = setup();
    const lines = await landingLines(async () => {
      t.controller.start(t.target(40_000));
      await settle();
      t.players[0].currentTime = 41.5;
      t.players[0].emit("playing");
    });
    expect(lines).toEqual(["[sb-debug] play:landing kind=landed n=1500"]);
    expect(t.misses()).toBe(0);
  });

  it("a position later than the tolerance is a miss: it is said and the miss is handed on, once", async () => {
    for (const [at, line] of [
      [45, "[sb-debug] play:landing kind=missed n=5000"],
      [42.5, "[sb-debug] play:landing kind=missed n=2500"],
    ] as const) {
      const t = setup();
      const lines = await landingLines(async () => {
        t.controller.start(t.target(40_000));
        await settle();
        t.players[0].currentTime = at;
        t.players[0].emit("playing");
      });
      expect(lines).toEqual([line]);
      expect(t.misses()).toBe(1);
    }
  });

  it("exactly 2 s off is still landed (inclusive)", async () => {
    const t = setup();
    await landingLines(async () => {
      t.controller.start(t.target(40_000));
      await settle();
      t.players[0].currentTime = 42;
      t.players[0].emit("playing");
    });
    expect(t.misses()).toBe(0);
  });

  /** `playing` and then `count - 1` timeupdates at `at` seconds: the reads the check makes. */
  function reads(
    player: { currentTime: number; emit(e: string): void },
    at: number,
    count: number,
  ) {
    player.currentTime = at;
    player.emit("playing");
    for (let n = 1; n < count; n += 1) player.emit("timeupdate");
  }

  it("the stick's 0 right after the load is not a miss: after the few reads it is said hidden, once, and nothing is handed on", async () => {
    const t = setup();
    const lines = await landingLines(async () => {
      t.controller.start(t.target(40_000));
      await settle();
      reads(t.players[0], 0, 8);
    });
    expect(lines).toEqual(["[sb-debug] play:landing kind=hidden n=5"]);
    expect(t.misses()).toBe(0);
  });

  it("the check is one-sided: a finite position well before the start (a copy seeking back to a keyframe) stays hidden, not a miss", async () => {
    const t = setup();
    const lines = await landingLines(async () => {
      t.controller.start(t.target(40_000));
      await settle();
      reads(t.players[0], 30, 5);
    });
    expect(lines).toEqual(["[sb-debug] play:landing kind=hidden n=5"]);
    expect(t.misses()).toBe(0);
  });

  it("a position hidden at first and then at the start is judged at the later read, landed", async () => {
    const t = setup();
    const lines = await landingLines(async () => {
      t.controller.start(t.target(40_000));
      await settle();
      t.players[0].currentTime = 0;
      t.players[0].emit("playing");
      t.players[0].emit("timeupdate");
      t.players[0].currentTime = 40.5;
      t.players[0].emit("timeupdate");
    });
    expect(lines).toEqual(["[sb-debug] play:landing kind=landed n=500"]);
    expect(t.misses()).toBe(0);
  });

  it("a position hidden at first and then past the tolerance is judged at the later read, a miss", async () => {
    const t = setup();
    const lines = await landingLines(async () => {
      t.controller.start(t.target(40_000));
      await settle();
      t.players[0].currentTime = 0;
      t.players[0].emit("playing");
      t.players[0].currentTime = 45;
      t.players[0].emit("timeupdate");
    });
    expect(lines).toEqual(["[sb-debug] play:landing kind=missed n=5000"]);
    expect(t.misses()).toBe(1);
  });

  it("gives up after the bound: a position that arrives later is not judged, so a playhead is never taken for a landing", async () => {
    const t = setup();
    const lines = await landingLines(async () => {
      t.controller.start(t.target(40_000));
      await settle();
      reads(t.players[0], 0, 5);
      t.players[0].currentTime = 40;
      t.players[0].emit("timeupdate");
      t.players[0].emit("playing");
    });
    expect(lines).toEqual(["[sb-debug] play:landing kind=hidden n=5"]);
    expect(t.misses()).toBe(0);
  });

  it("timeupdates before the first playing are not reads", async () => {
    const t = setup();
    const lines = await landingLines(async () => {
      t.controller.start(t.target(40_000));
      await settle();
      t.players[0].currentTime = 0;
      for (let n = 0; n < 6; n += 1) t.players[0].emit("timeupdate");
    });
    expect(lines).toEqual([]);
  });

  it("is judged at `playing`, not at a timeupdate", async () => {
    const t = setup();
    const lines = await landingLines(async () => {
      t.controller.start(t.target(40_000));
      await settle();
      t.players[0].currentTime = 50;
      t.players[0].emit("timeupdate");
    });
    expect(lines).toEqual([]);
    expect(t.misses()).toBe(0);
  });

  it("a throwing `onPlaying` handler of the screen does not skip the landing check", async () => {
    const t = setup({ playingThrows: true });
    const lines = await landingLines(async () => {
      t.controller.start(t.target(40_000));
      await settle();
      t.players[0].currentTime = 45;
      expect(() => t.players[0].emit("playing")).toThrow("synthetic");
    });
    expect(lines).toEqual(["[sb-debug] play:landing kind=missed n=5000"]);
    expect(t.misses()).toBe(1);
  });

  it("is judged once per tune: a later playing (after a stall or a pause) is not judged again", async () => {
    const t = setup();
    const lines = await landingLines(async () => {
      t.controller.start(t.target(40_000));
      await settle();
      for (const at of [40.2, 50, 60]) {
        t.players[0].currentTime = at;
        t.players[0].emit("playing");
      }
    });
    expect(lines).toHaveLength(1);
    expect(t.misses()).toBe(0);
  });

  it("a position the player cannot give is said unreadable after the reads", async () => {
    const t = setup();
    const lines = await landingLines(async () => {
      t.controller.start(t.target(40_000));
      await settle();
      reads(t.players[0], Number.NaN, 5);
    });
    expect(lines).toEqual(["[sb-debug] play:landing kind=unreadable n=5"]);
    expect(t.misses()).toBe(0);
  });

  it("says nothing for a playing before the load has finished", async () => {
    const t = setup();
    const release = t.holdLoad();
    const lines = await landingLines(async () => {
      t.controller.start(t.target(40_000));
      await settle();
      t.players[0].currentTime = 50;
      t.players[0].emit("playing");
    });
    expect(lines).toEqual([]);
    expect(t.misses()).toBe(0);
    release();
    await settle();
  });

  it("a stopped tune's playing is not judged", async () => {
    const t = setup();
    t.controller.start(t.target(40_000));
    await settle();
    const old = t.players[0];
    t.controller.start(t.target(100_000));
    await settle();
    old.currentTime = 50;
    old.emit("playing");
    expect(t.misses()).toBe(0);
  });

  it("a new tune is judged against its own start", async () => {
    const t = setup();
    const lines = await landingLines(async () => {
      t.controller.start(t.target(40_000));
      await settle();
      t.players[0].currentTime = 40;
      t.players[0].emit("playing");
      t.controller.start(t.target(100_000));
      await settle();
      const next = t.players[t.players.length - 1];
      next.currentTime = 110;
      next.emit("playing");
    });
    expect(lines).toEqual([
      "[sb-debug] play:landing kind=landed n=0",
      "[sb-debug] play:landing kind=missed n=10000",
    ]);
    expect(t.misses()).toBe(1);
  });

  it("prints no url, token or id", async () => {
    const t = setup();
    const lines = await landingLines(async () => {
      t.controller.start(t.target(40_000));
      await settle();
      t.players[0].currentTime = 41;
      t.players[0].emit("playing");
    });
    expect(lines.join("\n")).not.toMatch(
      /http|api_key|test\.invalid|[0-9a-f]{16}/,
    );
  });
});

describe("the per-tune summary line (a redundant trace for a log that loses single event lines, #85 run 10)", () => {
  /** The `[sb-debug] play:summary ...` lines printed while `run` runs. */
  async function summaryLines(run: () => Promise<void>): Promise<string[]> {
    const printed: string[] = [];
    const spy = jest.spyOn(console, "log").mockImplementation((...args) => {
      printed.push(args.map(String).join(" "));
    });
    try {
      await run();
    } finally {
      spy.mockRestore();
    }
    return printed.filter((l) => l.includes("play:summary"));
  }

  it("is said once per tune, at the first timeupdate after play(), with the route, whether playing ran and whether the timer is pending", async () => {
    const t = setup({ playTimeoutMs: 20_000 });
    const lines = await summaryLines(async () => {
      t.controller.start({ ...t.target(0), route: "stream", pin: "p" });
      await settle();
      t.players[0].emit("playing");
      t.players[0].emit("timeupdate");
      t.players[0].emit("timeupdate");
      await t.controller.stop();
    });
    expect(lines).toEqual([
      expect.stringMatching(/^\[sb-debug\] play:summary kind=stream n=\d+$/),
      "[sb-debug] play:summary kind=offset n=0",
      "[sb-debug] play:summary kind=playing n=1",
      "[sb-debug] play:summary kind=timer n=0",
    ]);
  });

  it("carries the start offset as a whole number of ms, the same as play:load, so the offset can be set against the picture time", async () => {
    const t = setup({ playTimeoutMs: 20_000 });
    const printed: string[] = [];
    const spy = jest.spyOn(console, "log").mockImplementation((...a) => {
      printed.push(a.map(String).join(" "));
    });
    try {
      t.controller.start(t.target(1_234_567.4));
      await settle();
      t.players[0].emit("timeupdate");
      await t.controller.stop();
    } finally {
      spy.mockRestore();
    }
    expect(printed).toContain("[sb-debug] play:load n=1234567");
    expect(printed).toContain("[sb-debug] play:summary kind=offset n=1234567");
  });

  it("a timeupdate before the `playing` event reads playing=0 and the timer still pending", async () => {
    const t = setup({ playTimeoutMs: 20_000 });
    const lines = await summaryLines(async () => {
      t.controller.start(t.target(0));
      await settle();
      t.players[0].emit("timeupdate");
      await t.controller.stop();
    });
    expect(lines).toEqual([
      expect.stringMatching(/^\[sb-debug\] play:summary kind=transcode n=\d+$/),
      "[sb-debug] play:summary kind=offset n=0",
      "[sb-debug] play:summary kind=playing n=0",
      "[sb-debug] play:summary kind=timer n=1",
    ]);
  });

  it("each tune says its own, once: a second tune is not silenced by the first", async () => {
    const t = setup({ playTimeoutMs: 20_000 });
    const lines = await summaryLines(async () => {
      t.controller.start(t.target(0));
      await settle();
      t.players[0].emit("timeupdate");
      t.players[0].emit("timeupdate");
      t.controller.start({ ...t.target(0), route: "stream", pin: "p" });
      await settle();
      const next = t.players[t.players.length - 1];
      next.emit("timeupdate");
      next.emit("timeupdate");
      await t.controller.stop();
    });
    expect(lines).toHaveLength(8);
    expect(lines[0]).toContain("kind=transcode");
    expect(lines[4]).toContain("kind=stream");
  });

  it("says nothing for a timeupdate before play() (the load's own), nor for a stopped tune", async () => {
    const t = setup({ playTimeoutMs: 20_000 });
    const release = t.holdLoad();
    const lines = await summaryLines(async () => {
      t.controller.start(t.target(0));
      await settle();
      t.players[0].emit("timeupdate");
    });
    expect(lines).toEqual([]);
    release();
    await settle();
    const stopped = await summaryLines(async () => {
      const old = t.players[0];
      t.controller.start(t.target(0));
      await settle();
      old.emit("timeupdate");
      await t.controller.stop();
    });
    expect(stopped).toEqual([]);
  });

  it("prints no url, token or id", async () => {
    const t = setup({ playTimeoutMs: 20_000 });
    const lines = await summaryLines(async () => {
      t.controller.start(t.target(0));
      await settle();
      t.players[0].emit("timeupdate");
      await t.controller.stop();
    });
    expect(lines.join("\n")).not.toMatch(
      /http|api_key|test\.invalid|[0-9a-f]{16}/,
    );
  });
});

describe("the failure status trace", () => {
  async function failureLines(run: () => Promise<void>): Promise<string[]> {
    const printed: string[] = [];
    const spy = jest.spyOn(console, "log").mockImplementation((...args) => {
      printed.push(args.map(String).join(" "));
    });
    try {
      await run();
    } finally {
      spy.mockRestore();
    }
    return printed.filter((l) =>
      /play:(enginefailed|loadfailed|failstatus)/.test(l),
    );
  }

  it("says the status as a whole number beside the failure, for a failure after the load", async () => {
    const t = setup();
    const lines = await failureLines(async () => {
      t.controller.start(t.target());
      await settle();
      t.engines[0].fail({ kind: "stream", code: 1001, httpStatus: 403 });
    });
    expect(lines).toEqual([
      "[sb-debug] play:enginefailed kind=stream n=1001",
      "[sb-debug] play:failstatus n=403",
    ]);
  });

  it("says it for a failure of the load too", async () => {
    const t = setup({
      loadFailure: { kind: "stream", code: 1001, httpStatus: 404 },
    });
    const lines = await failureLines(async () => {
      t.controller.start(t.target());
      await settle();
    });
    expect(lines).toEqual([
      "[sb-debug] play:loadfailed kind=stream n=1001",
      "[sb-debug] play:failstatus n=404",
    ]);
  });

  it("says nothing extra when there is no status", async () => {
    const t = setup();
    const lines = await failureLines(async () => {
      t.controller.start(t.target());
      await settle();
      t.engines[0].fail({ kind: "player", code: 3016 });
    });
    expect(lines).toEqual(["[sb-debug] play:enginefailed kind=player n=3016"]);
  });
});

describe("the first-play timeout (Fire's TuneFailure.TIMEOUT, 20 s)", () => {
  it("reports a timeout when nothing plays within the limit, once", async () => {
    const t = setup({ playTimeoutMs: 60 });
    t.controller.start(t.target());
    await settle();
    expect(t.errors).toEqual([]);
    await new Promise((r) => setTimeout(r, 120));
    expect(t.errors).toEqual(["timeout"]);
    await new Promise((r) => setTimeout(r, 120));
    expect(t.errors).toEqual(["timeout"]);
  });

  it("counts a load that never finishes as nothing playing", async () => {
    const t = setup({ playTimeoutMs: 60 });
    const release = t.holdLoad();
    t.controller.start(t.target());
    await new Promise((r) => setTimeout(r, 140));
    expect(t.errors).toEqual(["timeout"]);
    release();
    await settle();
  });

  it("says nothing when the picture plays in time", async () => {
    const t = setup({ playTimeoutMs: 80 });
    t.controller.start(t.target());
    await settle();
    t.players[0].emit("playing");
    await new Promise((r) => setTimeout(r, 160));
    expect(t.errors).toEqual([]);
  });

  it("says nothing for a tune that was stopped, or replaced by the next one", async () => {
    const stopped = setup({ playTimeoutMs: 80 });
    stopped.controller.start(stopped.target());
    await settle();
    await stopped.controller.stop();
    await new Promise((r) => setTimeout(r, 160));
    expect(stopped.errors).toEqual([]);

    const replaced = setup({ playTimeoutMs: 80 });
    replaced.controller.start(replaced.target());
    await settle();
    replaced.controller.start(replaced.target());
    await settle();
    replaced.players[replaced.players.length - 1].emit("playing");
    await new Promise((r) => setTimeout(r, 160));
    expect(replaced.errors).toEqual([]);
  });

  it("has no timeout when none is given", async () => {
    const t = setup();
    t.controller.start(t.target());
    await new Promise((r) => setTimeout(r, 120));
    expect(t.errors).toEqual([]);
    await t.controller.stop();
  });
});

describe("the first tune of the process waits longer for its first picture (Fire v1.0.0, COLD_PLAYING_TIMEOUT 45 s)", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });
  const tick = (ms: number) => jest.advanceTimersByTimeAsync(ms);
  // The claim of the Fire's `coldPlay.getAndSet(false)`: true once, for the first tune that asks.
  const coldSetup = () => {
    let first = true;
    return setup({
      playTimeoutMs: 20_000,
      coldPlay: {
        timeoutMs: 45_000,
        claim: () => {
          const was = first;
          first = false;
          return was;
        },
      },
    });
  };

  it("the first tune with nothing playing is dead at 45 s, not before", async () => {
    const t = coldSetup();
    t.controller.start(t.target());
    await tick(44_900);
    expect(t.errors).toEqual([]);
    await tick(200);
    expect(t.errors).toEqual(["timeout"]);
    await t.controller.stop();
  });

  it("the first tune that plays at 30 s is not killed", async () => {
    const t = coldSetup();
    t.controller.start(t.target());
    await tick(30_000);
    t.players[0].emit("playing");
    await tick(60_000);
    expect(t.errors).toEqual([]);
    await t.controller.stop();
  });

  it("a later tune is dead at 20 s, not before", async () => {
    const t = coldSetup();
    t.controller.start(t.target());
    await tick(1_000);
    t.players[0].emit("playing");
    t.controller.start(t.target());
    await tick(19_900);
    expect(t.errors).toEqual([]);
    await tick(200);
    expect(t.errors).toEqual(["timeout"]);
    await t.controller.stop();
  });

  it("a retry after the first tune timed out is a later tune: dead 20 s after it starts", async () => {
    const t = coldSetup();
    t.controller.start(t.target());
    await tick(45_100);
    expect(t.errors).toEqual(["timeout"]);
    t.controller.start(t.target());
    await tick(19_900);
    expect(t.errors).toEqual(["timeout"]);
    await tick(200);
    expect(t.errors).toEqual(["timeout", "timeout"]);
    await t.controller.stop();
  });

  it("a seek or a resume (a new tune of the same stream) restarts the wait at 20 s, even on the first stream", async () => {
    const t = coldSetup();
    t.controller.start(t.target());
    await tick(5_000);
    t.players[0].emit("playing");
    t.controller.start(t.target(120_000));
    await tick(19_900);
    expect(t.errors).toEqual([]);
    await tick(200);
    expect(t.errors).toEqual(["timeout"]);
    await t.controller.stop();
  });

  it("the claim is spent by the first tune whatever happens to it: a tune that replaces it before it plays waits 20 s", async () => {
    const t = coldSetup();
    t.controller.start(t.target());
    await tick(1_000);
    t.controller.start(t.target());
    await tick(19_900);
    expect(t.errors).toEqual([]);
    await tick(200);
    expect(t.errors).toEqual(["timeout"]);
    await t.controller.stop();
  });

  it("with no cold setting every tune waits playTimeoutMs", async () => {
    const t = setup({ playTimeoutMs: 20_000 });
    t.controller.start(t.target());
    await tick(20_100);
    expect(t.errors).toEqual(["timeout"]);
    await t.controller.stop();
  });

  // Fire v1.0.0 TuneController.watchEnd: a stall in a play that had reached playing, with no Playing within 20 s, is a
  // failure (StallTimeout) that goes the way of any failed play; it is not a "timeout" (no first picture ever came).
  it("a stall after playing that lasts 20 s fails as a player error, not before", async () => {
    const t = setup({ playTimeoutMs: 20_000 });
    t.controller.start(t.target());
    await tick(1_000);
    t.players[0].emit("playing");
    t.players[0].emit("waiting");
    await tick(19_900);
    expect(t.errors).toEqual([]);
    await tick(200);
    expect(t.errors).toEqual(["player"]);
    await t.controller.stop();
  });

  // Fire seeks its one player (BehindPlay `seekTo`); so does `seek`, on a tune that has played (#486).
  it("seek moves the playing tune's player in place, plays nothing and reports seeked once", async () => {
    const t = setup({ playTimeoutMs: 20_000 });
    t.controller.start(t.target(60_000));
    await tick(1_000);
    // Nothing has played yet: there is nothing to seek.
    expect(t.controller.seek(30_000)).toBe(false);
    t.players[0].emit("playing");
    // The engine's own seek at the load is not the viewer's.
    t.players[0].emit("seeked");
    expect(t.seeks()).toBe(0);
    const plays = t.players[0].plays;
    expect(t.controller.seek(30_000)).toBe(true);
    expect(t.players[0].currentTime).toBe(30);
    // Below where the tune started, and still the viewer's position.
    expect(t.controller.positionMs()).toBe(30_000);
    expect(t.players[0].plays).toBe(plays);
    expect(t.engines).toHaveLength(1);
    t.players[0].emit("seeked");
    t.players[0].emit("seeked");
    expect(t.seeks()).toBe(1);
    await tick(30_000);
    expect(t.errors).toEqual([]);
    await t.controller.stop();
    expect(t.controller.seek(10_000)).toBe(false);
  });

  it("refuses to seek a failed player, an ended one, and one that will not take the position", async () => {
    for (const fault of ["failed", "ended", "throws"]) {
      const t = setup({ playTimeoutMs: 20_000 });
      t.controller.start(t.target(60_000));
      await tick(1_000);
      t.players[0].emit("playing");
      const player = t.players[0];
      if (fault === "failed") player.emit("error");
      if (fault === "ended")
        Object.defineProperty(player, "ended", { get: () => true });
      if (fault === "throws")
        Object.defineProperty(player, "currentTime", {
          get: () => 60,
          set: () => {
            throw new Error("no");
          },
        });
      expect(t.controller.seek(30_000)).toBe(false);
      // The tune's own start still stands: a position below the refused target is not the viewer's.
      if (fault === "throws") expect(t.controller.positionMs()).toBe(60_000);
      await t.controller.stop();
    }
  });

  it("a playing event while the element is still seeking neither lands the seek nor ends its timer", async () => {
    const t = setup({ playTimeoutMs: 20_000 });
    t.controller.start(t.target());
    await tick(1_000);
    t.players[0].emit("playing");
    t.controller.seek(30_000);
    Object.assign(t.players[0], { seeking: true });
    const pictures = t.plays();
    t.players[0].emit("playing");
    expect(t.plays()).toBe(pictures);
    await tick(20_100);
    expect(t.errors).toEqual(["timeout"]);
    // The landing that does come is still taken.
    t.players[0].emit("seeked");
    expect(t.seeks()).toBe(1);
    await t.controller.stop();
  });

  it("an older seek's queued seeked neither lands the newer seek nor ends its timer (#732)", async () => {
    const t = setup({ playTimeoutMs: 20_000 });
    t.controller.start(t.target());
    await tick(1_000);
    t.players[0].emit("playing");
    t.controller.seek(30_000);
    t.controller.seek(40_000);
    Object.assign(t.players[0], { seeking: true });
    t.players[0].emit("seeked");
    expect(t.seeks()).toBe(0);
    await tick(20_100);
    expect(t.errors).toEqual(["timeout"]);
    await t.controller.stop();
  });

  it("the newer seek lands once the older one's queued seeked has passed (#732)", async () => {
    const t = setup({ playTimeoutMs: 20_000 });
    t.controller.start(t.target());
    await tick(1_000);
    t.players[0].emit("playing");
    t.controller.seek(30_000);
    t.controller.seek(40_000);
    Object.assign(t.players[0], { seeking: true });
    t.players[0].emit("seeked");
    t.players[0].emit("seeked");
    expect(t.seeks()).toBe(1);
    await tick(30_000);
    expect(t.errors).toEqual([]);
    await t.controller.stop();
  });

  // The element drops an older seek's own events when a newer one aborts it: one `seeked`, and it is the newer one's.
  it("one seeked for two seeks, the element done seeking, lands the newer one (#732)", async () => {
    const t = setup({ playTimeoutMs: 20_000 });
    t.controller.start(t.target());
    await tick(1_000);
    t.players[0].emit("playing");
    t.controller.seek(30_000);
    t.controller.seek(40_000);
    Object.assign(t.players[0], { seeking: false });
    t.players[0].emit("seeked");
    expect(t.seeks()).toBe(1);
    await tick(30_000);
    expect(t.errors).toEqual([]);
    await t.controller.stop();
  });

  // A `waiting` and then a landing with only the current frame: the seek is out until its picture.
  it.each([
    ["during the seek", true],
    ["before the seek", false],
  ])(
    "a seek that lands short of data after a waiting %s times out as a seek (#732)",
    async (_, during) => {
      const t = setup({ playTimeoutMs: 20_000 });
      t.controller.start(t.target());
      await tick(1_000);
      t.players[0].emit("playing");
      if (!during) t.players[0].emit("waiting");
      t.controller.seek(30_000);
      Object.assign(t.players[0], { seeking: true });
      if (during) t.players[0].emit("waiting");
      Object.assign(t.players[0], { seeking: false, readyState: 2 });
      t.players[0].emit("seeked");
      expect(t.seeks()).toBe(0);
      await tick(20_100);
      expect(t.errors).toEqual(["timeout"]);
      await t.controller.stop();
    },
  );

  it.each([
    ["with enough data to play on", { readyState: 4 }, 1],
    ["on a paused picture", { readyState: 2, paused: true }, 1],
    ["that gets its picture in time", { readyState: 2 }, 0],
  ])(
    "a seek after a waiting that lands %s is no failure (#732)",
    async (name, state, seeks) => {
      const t = setup({ playTimeoutMs: 20_000 });
      t.controller.start(t.target());
      await tick(1_000);
      t.players[0].emit("playing");
      t.controller.seek(30_000);
      t.players[0].emit("waiting");
      Object.assign(t.players[0], state);
      t.players[0].emit("seeked");
      expect(t.seeks()).toBe(seeks);
      if (seeks === 0) {
        const pictures = t.plays();
        t.players[0].emit("playing");
        expect(t.plays()).toBe(pictures + 1);
      }
      await tick(20_100);
      expect(t.errors).toEqual([]);
      // The seek is over, so a later stall is the player's.
      Object.assign(t.players[0], { paused: false });
      t.players[0].emit("waiting");
      await tick(20_100);
      expect(t.errors).toEqual(["player"]);
      await t.controller.stop();
    },
  );

  it("a seek held short of data lands when the viewer pauses (#732)", async () => {
    const t = setup({ playTimeoutMs: 20_000 });
    t.controller.start(t.target());
    await tick(1_000);
    t.players[0].emit("playing");
    t.controller.seek(30_000);
    t.players[0].emit("waiting");
    Object.assign(t.players[0], { readyState: 2 });
    t.players[0].emit("seeked");
    expect(t.seeks()).toBe(0);
    t.controller.pause();
    t.players[0].emit("pause");
    expect(t.seeks()).toBe(1);
    await tick(20_100);
    expect(t.errors).toEqual([]);
    await t.controller.stop();
  });

  it("a seek after a waiting that got its picture lands at once (#732)", async () => {
    const t = setup({ playTimeoutMs: 20_000 });
    t.controller.start(t.target());
    await tick(1_000);
    t.players[0].emit("playing");
    t.players[0].emit("waiting");
    t.players[0].emit("playing");
    t.controller.seek(30_000);
    Object.assign(t.players[0], { readyState: 2 });
    t.players[0].emit("seeked");
    expect(t.seeks()).toBe(1);
    await t.controller.stop();
  });

  it("a second seek over a held one is not landed by a pause (#732)", async () => {
    const t = setup({ playTimeoutMs: 20_000 });
    t.controller.start(t.target());
    await tick(1_000);
    t.players[0].emit("playing");
    t.controller.seek(30_000);
    t.players[0].emit("waiting");
    Object.assign(t.players[0], { readyState: 2 });
    t.players[0].emit("seeked");
    t.controller.seek(40_000);
    t.players[0].emit("seeking");
    t.players[0].emit("pause");
    expect(t.seeks()).toBe(0);
    await t.controller.stop();
  });

  it("refuses to seek a player whose position was dropped (#733)", async () => {
    const t = setup();
    t.controller.start(t.target());
    await tick(1_000);
    t.players[0].emit("playing");
    t.controller.dropPosition();
    expect(t.controller.seek(30_000)).toBe(false);
    await t.controller.stop();
  });

  it("a seek in place that never lands fails as a timeout after 20 s", async () => {
    const t = setup({ playTimeoutMs: 20_000 });
    t.controller.start(t.target());
    await tick(1_000);
    t.players[0].emit("playing");
    t.controller.seek(30_000);
    await tick(19_900);
    expect(t.errors).toEqual([]);
    await tick(200);
    expect(t.errors).toEqual(["timeout"]);
    await t.controller.stop();
  });

  it("refuses to seek once a stop or a new tune is asked for, before the player is released", async () => {
    const t = setup();
    t.controller.start(t.target());
    await tick(1_000);
    t.players[0].emit("playing");
    const stopped = t.controller.stop();
    expect(t.controller.seek(30_000)).toBe(false);
    await stopped;
  });

  it("a seek paused and resumed before it lands is still timed", async () => {
    const t = setup({ playTimeoutMs: 20_000 });
    t.controller.start(t.target());
    await tick(1_000);
    t.players[0].emit("playing");
    t.controller.seek(30_000);
    t.players[0].emit("pause");
    Object.assign(t.players[0], { seeking: true });
    t.controller.resume();
    await tick(20_100);
    expect(t.errors).toEqual(["timeout"]);
    await t.controller.stop();
  });

  // Fire: the seek's 20 s timer runs through Pause and Play, from the seek.
  it.each([
    ["paused", false],
    ["paused and played on", true],
  ])(
    "a seek with no data yet, %s, times out from the seek (#821)",
    async (_, on) => {
      const t = setup({ playTimeoutMs: 20_000 });
      t.controller.start(t.target());
      await tick(1_000);
      t.players[0].emit("playing");
      t.controller.seek(30_000);
      Object.assign(t.players[0], { seeking: true });
      await tick(10_000);
      t.controller.pause();
      t.players[0].emit("pause");
      if (on) t.controller.resume();
      await tick(9_900);
      expect(t.errors).toEqual([]);
      await tick(200);
      expect(t.errors).toEqual(["timeout"]);
      await t.controller.stop();
    },
  );

  it("a seek before the landing check is judged ends that check: it is not a missed landing", async () => {
    const t = setup();
    t.controller.start(t.target(60_000));
    await tick(1_000);
    // The player cannot say its position at the first picture, so the check is still out.
    t.players[0].currentTime = Number.NaN;
    t.players[0].emit("playing");
    t.controller.seek(30_000);
    t.players[0].currentTime = 60;
    t.players[0].emit("timeupdate");
    expect(t.misses()).toBe(0);
    await t.controller.stop();
  });

  // The element's own seek after the first picture, armed by its `seeking` event.
  it("a seek of the element that shows no picture in 20 s fails as a player error, not before", async () => {
    const t = setup({ playTimeoutMs: 20_000 });
    t.controller.start(t.target());
    await tick(1_000);
    t.players[0].emit("playing");
    t.players[0].emit("seeking");
    await tick(19_900);
    expect(t.errors).toEqual([]);
    await tick(200);
    expect(t.errors).toEqual(["player"]);
    await t.controller.stop();
  });

  it("a seek that lands or plays is not a failure", async () => {
    for (const ending of ["seeked", "playing"]) {
      const t = setup({ playTimeoutMs: 20_000 });
      t.controller.start(t.target());
      await tick(1_000);
      t.players[0].emit("playing");
      t.players[0].emit("seeking");
      await tick(5_000);
      t.players[0].emit(ending);
      await tick(60_000);
      expect(t.errors).toEqual([]);
      await t.controller.stop();
    }
  });

  it("a seek's timer ends with a pause, the end, a new tune and a stop", async () => {
    for (const ending of ["pause", "ended", "tune", "stop"]) {
      const t = setup({ playTimeoutMs: 20_000 });
      t.controller.start(t.target());
      await tick(1_000);
      t.players[0].emit("playing");
      t.players[0].emit("seeking");
      if (ending === "tune") t.controller.start(t.target());
      else if (ending === "stop") await t.controller.stop();
      else t.players[0].emit(ending);
      t.errors.length = 0;
      await tick(60_000);
      expect(t.errors).toEqual(ending === "tune" ? ["timeout"] : []);
      await t.controller.stop();
    }
  });

  it("a seek before any picture arms nothing of its own", async () => {
    const t = setup({ playTimeoutMs: 20_000 });
    t.controller.start(t.target());
    await tick(100);
    t.players[0].emit("seeking");
    await tick(20_100);
    expect(t.errors).toEqual(["timeout"]);
    await t.controller.stop();
  });

  it("a stall that ends in playing is not a failure", async () => {
    const t = setup({ playTimeoutMs: 20_000 });
    t.controller.start(t.target());
    await tick(1_000);
    t.players[0].emit("playing");
    t.players[0].emit("waiting");
    await tick(10_000);
    t.players[0].emit("playing");
    await tick(60_000);
    expect(t.errors).toEqual([]);
    await t.controller.stop();
  });

  it("a pause, or the end of the programme, ends the stall's timer", async () => {
    for (const ending of ["pause", "ended"]) {
      const t = setup({ playTimeoutMs: 20_000 });
      t.controller.start(t.target());
      await tick(1_000);
      t.players[0].emit("playing");
      t.players[0].emit("waiting");
      t.players[0].emit(ending);
      await tick(60_000);
      expect(t.errors).toEqual([]);
      await t.controller.stop();
    }
  });

  // Fire's resume timer: a stall that began while paused sends no new `waiting` when play() is called again.
  it("a resume that brings no picture in 20 s fails as a player error, not before", async () => {
    const t = setup({ playTimeoutMs: 20_000 });
    t.controller.start(t.target());
    await tick(100);
    t.players[0].emit("playing");
    t.controller.pause();
    t.players[0].emit("pause");
    await tick(60_000);
    expect(t.errors).toEqual([]);
    t.controller.resume();
    await tick(19_900);
    expect(t.errors).toEqual([]);
    await tick(200);
    expect(t.errors).toEqual(["player"]);
    await t.controller.stop();
  });

  it("a resume that plays is not a failure", async () => {
    const t = setup({ playTimeoutMs: 20_000 });
    t.controller.start(t.target());
    await tick(100);
    t.players[0].emit("playing");
    t.controller.pause();
    t.players[0].emit("pause");
    t.controller.resume();
    await tick(3_000);
    t.players[0].emit("playing");
    await tick(60_000);
    expect(t.errors).toEqual([]);
    await t.controller.stop();
  });

  it("a resume before any picture arms nothing of its own", async () => {
    const t = setup({ playTimeoutMs: 20_000 });
    t.controller.start(t.target());
    await tick(100);
    t.controller.resume();
    await tick(20_100);
    expect(t.errors).toEqual(["timeout"]);
    await t.controller.stop();
  });

  it("a waiting before the first picture arms nothing of its own", async () => {
    const t = setup({ playTimeoutMs: 20_000 });
    t.controller.start(t.target());
    await tick(5_000);
    t.players[0].emit("waiting");
    await tick(15_100);
    expect(t.errors).toEqual(["timeout"]);
    await t.controller.stop();
  });
});

describe("the status handed to the error callback (it decides fallback versus sign-out)", () => {
  it("is the failure's HTTP status for a failure after the load", async () => {
    const t = setup();
    t.controller.start(t.target());
    await settle();
    t.engines[0].fail({ kind: "stream", code: 1001, httpStatus: 403 });
    expect(t.errors).toEqual(["stream"]);
    expect(t.statuses).toEqual([403]);
  });

  it("is the failure's HTTP status for a failure of the load", async () => {
    const t = setup({
      loadFailure: { kind: "stream", code: 1001, httpStatus: 401 },
    });
    t.controller.start(t.target());
    await settle();
    expect(t.statuses).toEqual([401]);
  });

  it("is absent for a failure with no status, and for a timeout", async () => {
    const t = setup({ playTimeoutMs: 40 });
    t.controller.start(t.target());
    await settle();
    t.engines[0].fail({ kind: "player", code: 3016 });
    await new Promise((r) => setTimeout(r, 80));
    expect(t.statuses).toEqual([undefined]);
  });
});

describe("the first readable position is handed to the screen once, apart from the landing check", () => {
  it("a first `playing` while the position is still hidden, then a timeupdate that can say it: handed once, at that read", async () => {
    const t = setup({ debugPosition: true });
    t.controller.start(t.target(40_000));
    await settle();
    t.players[0].currentTime = 0;
    t.players[0].emit("playing");
    expect(t.landed).toEqual([]);
    t.players[0].currentTime = 40.2;
    t.players[0].emit("timeupdate");
    t.players[0].emit("timeupdate");
    expect(t.landed).toEqual([40_200]);
  });

  it("still handed when the position stays hidden for more than the landing check's five reads", async () => {
    const t = setup({ debugPosition: true });
    t.controller.start(t.target(40_000));
    await settle();
    t.players[0].currentTime = 0;
    t.players[0].emit("playing");
    for (let i = 0; i < 12; i++) t.players[0].emit("timeupdate");
    expect(t.landed).toEqual([]);
    t.players[0].currentTime = 41;
    t.players[0].emit("timeupdate");
    expect(t.landed).toEqual([41_000]);
  });

  it("a position that stays hidden for 15 s is given up on", async () => {
    const t = setup({ debugPosition: true });
    const now = jest.spyOn(Date, "now");
    try {
      now.mockReturnValue(1_000_000);
      t.controller.start(t.target(40_000));
      await settle();
      t.players[0].currentTime = 0;
      t.players[0].emit("playing");
      now.mockReturnValue(1_000_000 + 16_000);
      t.players[0].emit("timeupdate");
      t.players[0].currentTime = 41;
      t.players[0].emit("timeupdate");
      expect(t.landed).toEqual([]);
    } finally {
      now.mockRestore();
    }
  });

  it("a handler that throws neither escapes nor stops the missed-landing fallback", async () => {
    const t = setup({ debugPosition: "throws" });
    t.controller.start(t.target(40_000));
    await settle();
    t.players[0].currentTime = 50;
    expect(() => t.players[0].emit("playing")).not.toThrow();
    expect(t.misses()).toBe(1);
  });

  it("with no handler (a release build) nothing is read for it", async () => {
    const t = setup();
    t.controller.start(t.target(40_000));
    await settle();
    t.players[0].currentTime = 41;
    t.players[0].emit("playing");
    expect(t.landed).toEqual([]);
  });
});

describe("debug traces to tell 'never played' from 'playing but black'", () => {
  async function lines(run: () => Promise<void>): Promise<string[]> {
    const printed: string[] = [];
    const spy = jest.spyOn(console, "log").mockImplementation((...args) => {
      printed.push(args.map(String).join(" "));
    });
    try {
      await run();
    } finally {
      spy.mockRestore();
    }
    return printed.map((l) => l.replace("[sb-debug] ", ""));
  }

  it("says the surface is given when the player is given it, and taken when it is taken back", async () => {
    const t = setup();
    const out = await lines(async () => {
      t.controller.attachSurface("h1");
      t.controller.start(t.target(0));
      await settle();
      t.controller.detachSurface("h1");
    });
    expect(out.filter((l) => l.startsWith("play:surface"))).toEqual([
      "play:surface kind=given",
      "play:surface kind=taken",
    ]);
  });

  it("while a tune is current and loaded it says the position, the ready state and the video frames, every period, and stops with the tune", async () => {
    const t = setup({ aliveMs: 15 });
    const player = () =>
      t.players[0] as FakePlayer & {
        readyState?: number;
        getVideoPlaybackQuality?: () => {
          totalVideoFrames: number;
          droppedVideoFrames: number;
        };
      };
    const out = await lines(async () => {
      t.controller.start(t.target(0));
      await settle();
      player().currentTime = 12.5;
      player().readyState = 4;
      player().getVideoPlaybackQuality = () => ({
        totalVideoFrames: 300,
        droppedVideoFrames: 2,
      });
      await new Promise((r) => setTimeout(r, 40));
      await t.controller.stop();
    });
    expect(out).toEqual(
      expect.arrayContaining([
        "play:alive n=12500",
        "play:ready n=4",
        "play:frames kind=total n=300",
        "play:frames kind=dropped n=2",
      ]),
    );
    const before = out.filter((l) => l.startsWith("play:alive")).length;
    await new Promise((r) => setTimeout(r, 40));
    const after = await lines(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(before).toBeGreaterThan(0);
    expect(after.filter((l) => l.startsWith("play:alive"))).toEqual([]);
  });

  it("a getter that throws does not hide the others", async () => {
    const t = setup({ aliveMs: 15 });
    const out = await lines(async () => {
      t.controller.start(t.target(0));
      await settle();
      Object.defineProperty(t.players[0], "currentTime", {
        get() {
          throw new Error("boom");
        },
      });
      (t.players[0] as unknown as { readyState: number }).readyState = 3;
      await new Promise((r) => setTimeout(r, 40));
      await t.controller.stop();
    });
    // The position was said before its getter began to throw (the first ticks) and never after the first ready line.
    const firstReady = out.indexOf("play:ready n=3");
    expect(firstReady).toBeGreaterThanOrEqual(0);
    expect(out.slice(firstReady).some((l) => l.startsWith("play:alive"))).toBe(
      false,
    );
  });

  it("a ready state outside 0 to 4 is not said", async () => {
    const t = setup({ aliveMs: 15 });
    const out = await lines(async () => {
      t.controller.start(t.target(0));
      await settle();
      (t.players[0] as unknown as { readyState: number }).readyState = 9;
      await new Promise((r) => setTimeout(r, 40));
      await t.controller.stop();
    });
    expect(out.some((l) => l.startsWith("play:ready"))).toBe(false);
  });

  it("without aliveMs (a release build) no timer is made", async () => {
    const t = setup();
    const spy = jest.spyOn(globalThis, "setInterval");
    try {
      t.controller.start(t.target(0));
      await settle();
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it("the timer ends with the engine (the fallback's dropEngine) and with the tune", async () => {
    const t = setup({ aliveMs: 15 });
    t.controller.start(t.target(0));
    await settle();
    await t.controller.dropEngine();
    const after = await lines(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(after.filter((l) => l.startsWith("play:alive"))).toEqual([]);
    await t.controller.stop();
  });

  it("a player that offers no ready state or frame count says only the position", async () => {
    const t = setup({ aliveMs: 15 });
    const out = await lines(async () => {
      t.controller.start(t.target(0));
      await settle();
      t.players[0].currentTime = 3;
      await new Promise((r) => setTimeout(r, 40));
      await t.controller.stop();
    });
    expect(out.some((l) => l.startsWith("play:alive"))).toBe(true);
    expect(out.some((l) => l.startsWith("play:ready"))).toBe(false);
    expect(out.some((l) => l.startsWith("play:frames"))).toBe(false);
  });
});

describe("one player across many tunes (reuseAcrossTunes)", () => {
  const FAILURE = { kind: "network", code: null } as unknown as EngineFailure;
  async function lines(run: () => Promise<void>): Promise<string[]> {
    const printed: string[] = [];
    const spy = jest.spyOn(console, "log").mockImplementation((...args) => {
      printed.push(args.map(String).join(" "));
    });
    try {
      await run();
    } finally {
      spy.mockRestore();
    }
    return printed.map((l) => l.replace("[sb-debug] ", ""));
  }
  /** One tune after another the way the screen asks: the old engine dropped at the ask, then the new stream started, keeping the player. */
  async function tunes(t: ReturnType<typeof setup>, n: number) {
    t.controller.attachSurface("h1");
    t.controller.start(t.target(0));
    await settle();
    for (let i = 1; i < n; i++) {
      t.controller.dropEngine();
      t.controller.start(t.target(i * 1000), { keepPlayer: true });
      await settle();
    }
  }

  it("ON: twelve tunes make one player, each tune its own engine, the old engines destroyed", async () => {
    const t = setup({ reuseAcrossTunes: true });
    await tunes(t, 12);
    expect(t.players).toHaveLength(1);
    expect(t.engines).toHaveLength(12);
    expect(t.log.filter((l) => l.endsWith(".destroyed"))).toHaveLength(11);
    expect(t.log.filter((l) => l.includes("deinitialize"))).toHaveLength(0);
    expect(t.players[0].plays).toBe(12);
  });

  it("OFF: the same asks keep the player once only (the fallback's rule), the third gets a new one", async () => {
    const t = setup();
    await tunes(t, 3);
    expect(t.players).toHaveLength(2);
  });

  it("ON: each reused tune clears the surface handle, loads, then sets it, before play", async () => {
    const t = setup({ reuseAcrossTunes: true });
    await tunes(t, 3);
    const from = t.log.indexOf("e2.load 1");
    expect(from).toBeGreaterThan(0);
    const clear = t.log.lastIndexOf("p1.clearSurface h1", from);
    const set = t.log.indexOf("p1.setSurface h1", from);
    const play = t.log.indexOf("p1.play", from);
    expect(clear).toBeGreaterThan(-1);
    expect(clear).toBeLessThan(from);
    expect(set).toBeGreaterThan(from);
    expect(set).toBeLessThan(play);
  });

  it("ON: says the tune count since the player was made, and how long the reset took (debug only)", async () => {
    const t = setup({ reuseAcrossTunes: true });
    const out = await lines(async () => {
      await tunes(t, 9);
    });
    expect(out.filter((l) => l.startsWith("reuse:tune"))).toEqual(
      [2, 3, 4, 5, 6, 7, 8, 9].map((n) => `reuse:tune n=${n}`),
    );
    expect(out.filter((l) => l.startsWith("reuse:reset")).length).toBe(8);
    expect(out.some((l) => l.includes("reuserefused"))).toBe(false);
  });

  it("OFF: says none of that", async () => {
    const t = setup();
    const out = await lines(async () => {
      await tunes(t, 2);
    });
    expect(out.some((l) => l.startsWith("reuse:"))).toBe(false);
  });

  it("ON: a reused tune whose load fails is reported, and the next tune gets a fresh player", async () => {
    const t = setup({ reuseAcrossTunes: true });
    await tunes(t, 3);
    t.failNextLoads(FAILURE);
    t.controller.dropEngine();
    t.controller.start(t.target(0), { keepPlayer: true });
    await settle();
    expect(t.errors.length).toBeGreaterThan(0);
    t.failNextLoads(null);
    t.controller.dropEngine();
    t.controller.start(t.target(0), { keepPlayer: true });
    await settle();
    expect(t.players).toHaveLength(2);
    expect(t.players[1].plays).toBe(1);
  });

  it("ON: a player that reports an error is not kept for the next tune", async () => {
    const t = setup({ reuseAcrossTunes: true });
    await tunes(t, 2);
    t.players[0].emit("error");
    t.controller.dropEngine();
    t.controller.start(t.target(0), { keepPlayer: true });
    await settle();
    expect(t.players).toHaveLength(2);
  });

  it("ON: the first tune, with no player yet, is not a refused reuse", async () => {
    const t = setup({ reuseAcrossTunes: true });
    const out = await lines(async () => {
      t.controller.start(t.target(0), { keepPlayer: true });
      await settle();
    });
    expect(out.some((l) => l.includes("play:reuserefused"))).toBe(false);
    expect(t.players).toHaveLength(1);
  });

  it("ON: the surface handle goes back before the old engine is destroyed (the full release's order)", async () => {
    const t = setup({ reuseAcrossTunes: true });
    await tunes(t, 2);
    expect(t.log.indexOf("p1.clearSurface h1")).toBeGreaterThan(-1);
    expect(t.log.indexOf("p1.clearSurface h1")).toBeLessThan(
      t.log.indexOf("e1.destroy"),
    );
  });

  it("ON: a view handle that arrives while the new load is under way is held until it is ready, and given once", async () => {
    const t = setup({ reuseAcrossTunes: true });
    await tunes(t, 1);
    const release = t.holdLoad();
    t.controller.dropEngine();
    t.controller.start(t.target(1000), { keepPlayer: true });
    await settle();
    t.controller.attachSurface("h2");
    expect(t.log.filter((l) => l.includes("setSurface h2"))).toEqual([]);
    release();
    await settle();
    expect(t.log.filter((l) => l.includes("setSurface h2"))).toEqual([
      "p1.setSurface h2",
    ]);
    expect(t.log.indexOf("p1.setSurface h2")).toBeLessThan(
      t.log.lastIndexOf("p1.play"),
    );
  });

  it("ON: a view that goes while the load is under way is not given back after it", async () => {
    const t = setup({ reuseAcrossTunes: true });
    await tunes(t, 1);
    const release = t.holdLoad();
    t.controller.dropEngine();
    t.controller.start(t.target(1000), { keepPlayer: true });
    await settle();
    t.controller.detachSurface("h1");
    release();
    await settle();
    expect(t.log.filter((l) => l.includes("setSurface")).length).toBe(1);
  });

  it("ON: a start while the previous load is in flight interrupts it and still keeps the one player", async () => {
    const t = setup({ reuseAcrossTunes: true });
    await tunes(t, 2);
    const release = t.holdLoad();
    t.controller.dropEngine();
    t.controller.start(t.target(1000), { keepPlayer: true });
    await settle();
    t.controller.dropEngine();
    t.controller.start(t.target(2000), { keepPlayer: true });
    release();
    await settle();
    expect(t.players).toHaveLength(1);
    expect(t.errors).toEqual([]);
    expect(t.log.filter((l) => l.endsWith(".destroyed")).length).toBe(
      t.engines.length - 1,
    );
  });

  it("ON: rapid flips with overlapping starts and no wait between them end on one player, one live engine", async () => {
    const t = setup({ reuseAcrossTunes: true });
    await tunes(t, 2);
    for (let i = 0; i < 6; i++) {
      t.controller.dropEngine();
      t.controller.start(t.target(i * 1000), { keepPlayer: true });
    }
    await settle();
    await settle();
    expect(t.players).toHaveLength(1);
    expect(t.errors).toEqual([]);
    expect(t.log.filter((l) => l.endsWith(".destroyed")).length).toBe(
      t.engines.length - 1,
    );
  });

  it("ON: a late error from an old engine, after a reset, is not reported and does not make the player unkeepable", async () => {
    const t = setup({ reuseAcrossTunes: true });
    await tunes(t, 3);
    t.engines[0].fail(FAILURE);
    t.engines[1].fail(FAILURE);
    expect(t.errors).toEqual([]);
    t.controller.dropEngine();
    t.controller.start(t.target(0), { keepPlayer: true });
    await settle();
    expect(t.players).toHaveLength(1);
  });

  it("ON: a late error from an engine of a replaced player is not reported either", async () => {
    const t = setup({ reuseAcrossTunes: true });
    await tunes(t, 2);
    t.players[0].emit("error");
    t.controller.dropEngine();
    t.controller.start(t.target(0), { keepPlayer: true });
    await settle();
    expect(t.players).toHaveLength(2);
    const reported = t.errors.length;
    t.engines[0].fail(FAILURE);
    t.engines[1].fail(FAILURE);
    expect(t.errors).toHaveLength(reported);
    t.controller.dropEngine();
    t.controller.start(t.target(0), { keepPlayer: true });
    await settle();
    expect(t.players).toHaveLength(2);
  });

  it("ON: a failed reused load releases the player at once, and resume plays nothing", async () => {
    const t = setup({ reuseAcrossTunes: true });
    await tunes(t, 2);
    t.failNextLoads(FAILURE);
    t.controller.dropEngine();
    t.controller.start(t.target(0), { keepPlayer: true });
    await settle();
    expect(t.errors.length).toBe(1);
    expect(t.log).toContain("p1.deinitialize");
    const plays = t.players[0].plays;
    t.controller.resume();
    expect(t.players[0].plays).toBe(plays);
  });

  it("ON: a play() that throws on a reused tune is reported and the next tune gets a fresh player", async () => {
    const t = setup({ reuseAcrossTunes: true });
    await tunes(t, 2);
    t.players[0].play = () => {
      throw new Error("synthetic");
    };
    t.controller.dropEngine();
    t.controller.start(t.target(0), { keepPlayer: true });
    await settle();
    expect(t.errors).toEqual(["player"]);
    t.controller.dropEngine();
    t.controller.start(t.target(0), { keepPlayer: true });
    await settle();
    expect(t.players).toHaveLength(2);
  });

  it("ON: listeners and alive timers are back to one tune's worth after many tunes", async () => {
    const t = setup({ reuseAcrossTunes: true, aliveMs: 1000 });
    const made = jest.spyOn(globalThis, "setInterval");
    const cleared = jest.spyOn(globalThis, "clearInterval");
    try {
      await tunes(t, 1);
      const baseline = t.players[0].listenerCount();
      for (let i = 1; i < 15; i++) {
        t.controller.dropEngine();
        t.controller.start(t.target(i * 1000), { keepPlayer: true });
        await settle();
      }
      expect(t.players).toHaveLength(1);
      expect(t.players[0].listenerCount()).toBe(baseline);
      expect(
        made.mock.calls.length - cleared.mock.calls.length,
      ).toBeLessThanOrEqual(1);
    } finally {
      made.mockRestore();
      cleared.mockRestore();
      await t.controller.stop();
    }
  });

  it("ON: a release while a handle is held back ends the hold, so the next player is given the view's handle once", async () => {
    const t = setup({ reuseAcrossTunes: true });
    await tunes(t, 1);
    const release = t.holdLoad();
    t.controller.dropEngine();
    t.controller.start(t.target(1000), { keepPlayer: true });
    await settle();
    const stopping = t.controller.stop();
    release();
    await stopping;
    t.controller.attachSurface("h2");
    t.controller.start(t.target(0));
    await settle();
    expect(t.log.filter((l) => l === "p2.setSurface h2")).toHaveLength(1);
  });

  it("ON: the first tune of a fresh player that fails is not released by the reuse rule (only a kept player's is); a throw is, kept or not", async () => {
    const t = setup({ reuseAcrossTunes: true });
    t.failNextLoads(FAILURE);
    t.controller.attachSurface("h1");
    t.controller.start(t.target(0));
    await settle();
    expect(t.errors.length).toBe(1);
    expect(t.log.filter((l) => l.includes("deinitialize"))).toEqual([]);
    t.failNextLoads(null);
    t.breakEngine(true);
    t.controller.start(t.target(0), { keepPlayer: true });
    await settle();
    expect(t.log.filter((l) => l.includes("deinitialize")).length).toBe(1);
  });
});

describe("the compact periodic line and the first-frame signals (debug only)", () => {
  async function lines(run: () => Promise<void>): Promise<string[]> {
    const printed: string[] = [];
    const spy = jest.spyOn(console, "log").mockImplementation((...args) => {
      printed.push(args.map(String).join(" "));
    });
    try {
      await run();
    } finally {
      spy.mockRestore();
    }
    return printed.map((l) => l.replace("[sb-debug] ", ""));
  }
  type Rich = FakePlayer & {
    readyState?: number;
    paused?: boolean;
    getVideoPlaybackQuality?: () => {
      totalVideoFrames: number;
      droppedVideoFrames: number;
    };
  };

  it("one line says ready state, paused, position, buffer ahead, frames, dropped, surface, then the screen's own fields", async () => {
    const t = setup({
      aliveMs: 15,
      tickExtras: () => ({ st: 1, tn: 3, gd: 0 }),
    });
    const out = await lines(async () => {
      t.controller.attachSurface("h1");
      t.controller.start(t.target(0));
      await settle();
      const p = t.players[0] as Rich;
      p.currentTime = 12.5;
      p.readyState = 4;
      p.paused = false;
      (p as unknown as { videoWidth: number }).videoWidth = 1280;
      (p as unknown as { videoHeight: number }).videoHeight = 720;
      p.buffered = { length: 1, end: () => 15 };
      p.getVideoPlaybackQuality = () => ({
        totalVideoFrames: 300,
        droppedVideoFrames: 2,
      });
      await new Promise((r) => setTimeout(r, 40));
      await t.controller.stop();
    });
    expect(out).toContain(
      "live:tick rs=4 pa=0 pos=12500 bf=2500 fr=300 dr=2 vw=1280 vh=720 su=1 st=1 tn=3 gd=0",
    );
  });

  it("what the platform does not offer is -1, and a surface not given is 0", async () => {
    const t = setup({ aliveMs: 15 });
    const out = await lines(async () => {
      t.controller.start(t.target(0));
      await settle();
      t.players[0].currentTime = 3;
      await new Promise((r) => setTimeout(r, 40));
      await t.controller.stop();
    });
    expect(out).toContain(
      "live:tick rs=-1 pa=-1 pos=3000 bf=-1 fr=-1 dr=-1 vw=-1 vh=-1 su=0 st=-1 tn=-1 gd=-1",
    );
  });

  it("without aliveMs the line is not said", async () => {
    const t = setup();
    const out = await lines(async () => {
      t.controller.start(t.target(0));
      await settle();
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(out.some((l) => l.startsWith("live:tick"))).toBe(false);
  });

  it("the first-frame signals come at the first timeupdate and again, with the playing, timeupdate and frame times", async () => {
    const seen: Array<{
      playing: number | null;
      update: number | null;
      frames: number | null;
    }> = [];
    const t = setup({
      onFrameSignals: (s) => seen.push(s),
      frameRepeatMs: 20,
      framePollMs: 5,
    });
    t.controller.start(t.target(0));
    await settle();
    const p = t.players[0] as Rich;
    let total = 0;
    p.getVideoPlaybackQuality = () => ({
      totalVideoFrames: total,
      droppedVideoFrames: 0,
    });
    t.players[0].emit("playing");
    t.players[0].emit("timeupdate");
    expect(seen).toHaveLength(1);
    expect(seen[0].playing).not.toBeNull();
    expect(seen[0].update).not.toBeNull();
    expect(seen[0].frames).toBeNull();
    total = 10;
    await new Promise((r) => setTimeout(r, 70));
    expect(seen.length).toBe(3);
    expect(seen[2].frames).not.toBeNull();
    await t.controller.stop();
    const after = seen.length;
    await new Promise((r) => setTimeout(r, 50));
    expect(seen).toHaveLength(after);
  });

  it("a timeupdate before the playing event (the engine's seek to the start) is not a sign of a picture: nothing is said until playing", async () => {
    const seen: Array<{ playing: number | null; update: number | null }> = [];
    const t = setup({
      onFrameSignals: (s) => seen.push(s),
      frameRepeatMs: 1000,
      framePollMs: 5,
    });
    t.controller.start(t.target(5000));
    await settle();
    t.players[0].emit("timeupdate");
    expect(seen).toEqual([]);
    t.players[0].emit("playing");
    t.players[0].emit("timeupdate");
    expect(seen).toHaveLength(1);
    expect(seen[0].playing).not.toBeNull();
    expect(seen[0].update).not.toBeNull();
    await t.controller.stop();
  });

  it("a player with no frame count says null for it, and nothing is polled for ever", async () => {
    const seen: Array<{ frames: number | null }> = [];
    const t = setup({
      onFrameSignals: (s) => seen.push(s),
      frameRepeatMs: 10,
      framePollMs: 5,
    });
    t.controller.start(t.target(0));
    await settle();
    t.players[0].emit("playing");
    t.players[0].emit("timeupdate");
    await new Promise((r) => setTimeout(r, 40));
    expect(seen.every((s) => s.frames === null)).toBe(true);
    await t.controller.stop();
  });

  it("without the handler nothing is polled and nothing is said", async () => {
    const t = setup();
    const spy = jest.spyOn(globalThis, "setInterval");
    try {
      t.controller.start(t.target(0));
      await settle();
      t.players[0].emit("playing");
      t.players[0].emit("timeupdate");
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});

describe("the debug timers and handlers cannot leak or throw", () => {
  async function lines(run: () => Promise<void>): Promise<string[]> {
    const printed: string[] = [];
    const spy = jest.spyOn(console, "log").mockImplementation((...args) => {
      printed.push(args.map(String).join(" "));
    });
    try {
      await run();
    } finally {
      spy.mockRestore();
    }
    return printed.map((l) => l.replace("[sb-debug] ", ""));
  }
  type Rich = FakePlayer & {
    getVideoPlaybackQuality?: () => {
      totalVideoFrames: number;
      droppedVideoFrames: number;
    };
  };
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  type Seen = {
    playing: number | null;
    update: number | null;
    frames: number | null;
    counter: boolean;
  };

  it("a new start during polling ends the old tune's poll and repeats: nothing more is said for it", async () => {
    const seen: Seen[] = [];
    const t = setup({
      onFrameSignals: (s) => seen.push(s),
      frameRepeatMs: 30,
      framePollMs: 5,
    });
    t.controller.start(t.target(0));
    await settle();
    t.players[0].emit("playing");
    t.players[0].emit("timeupdate");
    expect(seen).toHaveLength(1);
    t.controller.start(t.target(0));
    await settle();
    await wait(100);
    expect(seen).toHaveLength(1);
    await t.controller.stop();
  });

  it("the kept-player path (releaseEngine) ends them too", async () => {
    const seen: Seen[] = [];
    const t = setup({
      reuseAcrossTunes: true,
      onFrameSignals: (s) => seen.push(s),
      frameRepeatMs: 30,
      framePollMs: 5,
    });
    t.controller.start(t.target(0));
    await settle();
    t.players[0].emit("playing");
    t.players[0].emit("timeupdate");
    t.controller.dropEngine();
    t.controller.start(t.target(1000), { keepPlayer: true });
    await settle();
    await wait(100);
    expect(seen).toHaveLength(1);
    await t.controller.stop();
  });

  it("a failed load starts none (the poll starts only after a good load)", async () => {
    const t = setup({
      loadFailure: { kind: "network", code: null } as never,
      onFrameSignals: () => undefined,
      framePollMs: 5,
    });
    const spy = jest.spyOn(globalThis, "setInterval");
    try {
      t.controller.start(t.target(0));
      await settle();
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it("an engine failure after the load, then the fallback's dropEngine, ends them", async () => {
    const seen: Seen[] = [];
    const t = setup({
      reuseAcrossTunes: true,
      onFrameSignals: (s) => seen.push(s),
      frameRepeatMs: 30,
      framePollMs: 5,
    });
    t.controller.start(t.target(0));
    await settle();
    t.players[0].emit("playing");
    t.players[0].emit("timeupdate");
    t.engines[0].fail({ kind: "network", code: null } as never);
    t.controller.dropEngine();
    await settle();
    await wait(100);
    expect(seen).toHaveLength(1);
    await t.controller.stop();
  });

  it("the poll gives up after 10 s: the counter is not read again", async () => {
    const t = setup({ onFrameSignals: () => undefined, framePollMs: 5 });
    const now = jest.spyOn(Date, "now");
    try {
      now.mockReturnValue(5_000_000);
      t.controller.start(t.target(0));
      await settle();
      const reads = { n: 0 };
      (t.players[0] as Rich).getVideoPlaybackQuality = () => {
        reads.n += 1;
        return { totalVideoFrames: 0, droppedVideoFrames: 0 };
      };
      await wait(30);
      expect(reads.n).toBeGreaterThan(0);
      now.mockReturnValue(5_000_000 + 10_001);
      await wait(30);
      const after = reads.n;
      await wait(40);
      expect(reads.n).toBe(after);
    } finally {
      now.mockRestore();
      await t.controller.stop();
    }
  });

  it("a counter that throws in the poll does not escape; the repeats still come, frames null", async () => {
    const seen: Seen[] = [];
    const t = setup({
      onFrameSignals: (s) => seen.push(s),
      frameRepeatMs: 20,
      framePollMs: 5,
    });
    t.controller.start(t.target(0));
    await settle();
    (t.players[0] as Rich).getVideoPlaybackQuality = () => {
      throw new Error("boom");
    };
    t.players[0].emit("playing");
    t.players[0].emit("timeupdate");
    await wait(70);
    expect(seen.length).toBe(3);
    expect(seen.every((s) => s.frames === null)).toBe(true);
    await t.controller.stop();
  });

  it("says whether the platform has a counter at all, so null frames can be told apart", async () => {
    const seen: Seen[] = [];
    const t = setup({
      onFrameSignals: (s) => seen.push(s),
      frameRepeatMs: 1000,
    });
    t.controller.start(t.target(0));
    await settle();
    t.players[0].emit("playing");
    t.players[0].emit("timeupdate");
    expect(seen[0].counter).toBe(false);
    await t.controller.stop();
    const t2 = setup({
      onFrameSignals: (s) => seen.push(s),
      frameRepeatMs: 1000,
    });
    t2.controller.start(t2.target(0));
    await settle();
    (t2.players[0] as Rich).getVideoPlaybackQuality = () => ({
      totalVideoFrames: 0,
      droppedVideoFrames: 0,
    });
    t2.players[0].emit("playing");
    t2.players[0].emit("timeupdate");
    expect(seen[1].counter).toBe(true);
    await t2.controller.stop();
  });

  it("handlers that throw (frame signals, the screen's tick fields) never escape", async () => {
    const t = setup({
      aliveMs: 15,
      onFrameSignals: () => {
        throw new Error("boom");
      },
      tickExtras: () => {
        throw new Error("boom");
      },
      frameRepeatMs: 20,
      framePollMs: 5,
    });
    const out = await lines(async () => {
      t.controller.start(t.target(0));
      await settle();
      t.players[0].emit("playing");
      expect(() => t.players[0].emit("timeupdate")).not.toThrow();
      await wait(50);
      await t.controller.stop();
    });
    expect(
      out.some(
        (l) => l.startsWith("live:tick") && l.endsWith("st=-1 tn=-1 gd=-1"),
      ),
    ).toBe(true);
  });

  it("getters that throw in the tick say -1 for their own field and hide no other", async () => {
    const t = setup({ aliveMs: 15 });
    const out = await lines(async () => {
      t.controller.start(t.target(0));
      await settle();
      const p = t.players[0] as FakePlayer & Record<string, unknown>;
      Object.defineProperty(p, "buffered", {
        get() {
          throw new Error("boom");
        },
      });
      Object.defineProperty(p, "readyState", {
        get() {
          throw new Error("boom");
        },
      });
      p.currentTime = 4;
      await wait(50);
      await t.controller.stop();
    });
    expect(
      out.some((l) => /^live:tick rs=-1 pa=-1 pos=4000 bf=-1 /.test(l)),
    ).toBe(true);
  });

  it("a position that cannot be read says bf -1, and a buffer behind the playhead says 0, never negative", async () => {
    const t = setup({ aliveMs: 15 });
    const out = await lines(async () => {
      t.controller.start(t.target(0));
      await settle();
      const p = t.players[0];
      p.currentTime = 10;
      p.buffered = { length: 1, end: () => 9 };
      await wait(40);
      await t.controller.stop();
    });
    expect(out.some((l) => /^live:tick .* pos=10000 bf=0 /.test(l))).toBe(true);
    expect(out.some((l) => /bf=-\d*[1-9]/.test(l.replace("bf=-1 ", "")))).toBe(
      false,
    );
  });
});

describe("the surface view's life, and the debug snapshot the marker reads (debug only)", () => {
  async function lines(run: () => Promise<void>): Promise<string[]> {
    const printed: string[] = [];
    const spy = jest.spyOn(console, "log").mockImplementation((...args) => {
      printed.push(args.map(String).join(" "));
    });
    try {
      await run();
    } finally {
      spy.mockRestore();
    }
    return printed.map((l) => l.replace("[sb-debug] ", ""));
  }

  it("says the view was created and destroyed, apart from the handle being given or taken", async () => {
    const t = setup();
    const out = await lines(async () => {
      t.controller.attachSurface("h1");
      t.controller.detachSurface("h1");
    });
    expect(out.filter((l) => l.startsWith("play:view"))).toEqual([
      "play:view kind=created",
      "play:view kind=destroyed",
    ]);
  });

  it("the snapshot says the decoded frames and the position in whole ms, -1 for what is not there", async () => {
    const t = setup();
    expect(t.controller.debugSnapshot()).toEqual({
      frames: -1,
      positionMs: -1,
    });
    t.controller.start(t.target(0));
    await settle();
    t.players[0].currentTime = 4.25;
    expect(t.controller.debugSnapshot()).toEqual({
      frames: -1,
      positionMs: 4250,
    });
    (
      t.players[0] as unknown as Record<string, unknown>
    ).getVideoPlaybackQuality = () => ({
      totalVideoFrames: 77,
      droppedVideoFrames: 0,
    });
    expect(t.controller.debugSnapshot()).toEqual({
      frames: 77,
      positionMs: 4250,
    });
    Object.defineProperty(t.players[0], "currentTime", {
      get() {
        throw new Error("boom");
      },
    });
    expect(t.controller.debugSnapshot()).toEqual({
      frames: 77,
      positionMs: -1,
    });
    await t.controller.stop();
  });
});

describe("the file ending (the `ended` event) is handed to the screen", () => {
  it("says it once to the screen for the current tune", async () => {
    const ended: number[] = [];
    const t = setup({ onEnded: () => ended.push(1) });
    t.controller.start(t.target(0));
    await settle();
    t.players[0].emit("ended");
    expect(ended).toHaveLength(1);
    await t.controller.stop();
  });

  it("says nothing for a tune that is over (a stop, or a newer tune)", async () => {
    const ended: number[] = [];
    const t = setup({ onEnded: () => ended.push(1) });
    t.controller.start(t.target(0));
    await settle();
    const first = t.players[0];
    t.controller.start(t.target(0));
    await settle();
    first.emit("ended");
    expect(ended).toEqual([]);
    await t.controller.stop();
  });

  it("a handler that throws never escapes into the platform's event dispatch", async () => {
    const t = setup({
      onEnded: () => {
        throw new Error("boom");
      },
    });
    t.controller.start(t.target(0));
    await settle();
    expect(() => t.players[0].emit("ended")).not.toThrow();
    await t.controller.stop();
  });

  it("without a handler an ended event is as before (a trace only)", async () => {
    const t = setup();
    t.controller.start(t.target(0));
    await settle();
    expect(() => t.players[0].emit("ended")).not.toThrow();
    await t.controller.stop();
  });
});

describe("PlayerController: releaseNow, for the app going to the background (#921)", () => {
  const playing = async () => {
    const t = setup();
    t.controller.attachSurface("h1");
    t.controller.start(t.target(0));
    await settle();
    return t;
  };
  const freed = (log: string[]) =>
    log.filter((l) => l.includes("deinitialize"));

  it("pauses and frees the player before it returns, with no await, even while the engine is slow to go", async () => {
    const t = await playing();
    t.holdDestroy();
    t.controller.releaseNow();
    expect(t.log).toContain("e1.destroy");
    expect(t.log).toContain("p1.clearSurface h1");
    expect(freed(t.log)).toEqual(["p1.deinitializeSync 1000"]);
    expect(t.drawn[t.drawn.length - 1]).toBeNull();
  });

  it("is safe after a stop that has not run yet: the player is freed once, at once", async () => {
    const t = await playing();
    void t.controller.stop();
    t.controller.releaseNow();
    expect(freed(t.log)).toEqual(["p1.deinitializeSync 1000"]);
    await settle();
    expect(freed(t.log)).toEqual(["p1.deinitializeSync 1000"]);
  });

  it("frees a player whose release is still waiting on the engine, and the release does not free it again", async () => {
    const t = await playing();
    const go = t.holdDestroy();
    void t.controller.stop();
    await settle();
    t.controller.releaseNow();
    expect(freed(t.log)).toEqual(["p1.deinitializeSync 1000"]);
    go();
    await settle();
    expect(freed(t.log)).toEqual(["p1.deinitializeSync 1000"]);
  });

  it("frees a player again that was still initializing, and plays nothing on it", async () => {
    const t = setup();
    const go = t.holdInit();
    t.controller.start(t.target(0));
    await settle();
    t.controller.releaseNow();
    go();
    await settle();
    expect(freed(t.log)).toEqual([
      "p1.deinitializeSync 1000",
      "p1.deinitialize",
    ]);
    expect(t.log).not.toContain("p1.engine");
  });

  it("the next start makes a new player and plays", async () => {
    const t = await playing();
    t.controller.releaseNow();
    t.controller.start(t.target(0));
    await settle();
    expect(t.players).toHaveLength(2);
    expect(t.log).toContain("p2.engine");
  });

  it("does nothing with no player", () => {
    const t = setup();
    t.controller.releaseNow();
    expect(t.log).toEqual([]);
  });
});
