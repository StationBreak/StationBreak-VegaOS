/**
 * The Shaka engine, tested against a fake of the vendored bundle and spies for the Shaka globals. Nothing here loads
 * the real bundle: it reads `navigator.userAgent` and `document` as soon as it runs, and only shakaGlobals.ts
 * provides those (see src/vendor/shaka/VENDOR.md).
 */

jest.mock("./platformLogging", () => ({
  quietPlatformLogs: jest.fn(() => true),
}));

jest.mock("./shakaGlobals", () => ({
  installShakaGlobals: jest.fn(),
  setShakaMediaElement: jest.fn(),
  releaseShakaMediaElement: jest.fn(),
}));

jest.mock("../../vendor/shaka/shaka-player.hls", () => {
  /** What a test can make each step of the engine's work do, and what the engine did. */
  const state = {
    configureResult: true,
    attachError: null as unknown,
    loadError: null as unknown,
    destroyError: null as unknown,
    constructorError: null as unknown,
    textError: null as unknown,
    steps: [] as string[],
    lastPlayer: null as unknown,
    playerConstructed: jest.fn(),
  };

  /** The `shaka.util.Error` the engine builds: numbers and data, and nothing else. */
  class FakeError {
    readonly severity: number;

    readonly category: number;

    readonly code: number;

    readonly data: readonly unknown[];

    constructor(
      severity: number,
      category: number,
      code: number,
      ...data: unknown[]
    ) {
      this.severity = severity;
      this.category = category;
      this.code = code;
      this.data = data;
    }
  }

  /** The error table, with the numbers the vendored build uses. */
  const Error_ = Object.assign(FakeError, {
    Severity: { RECOVERABLE: 1, CRITICAL: 2 },
    Category: {
      NETWORK: 1,
      TEXT: 2,
      MEDIA: 3,
      MANIFEST: 4,
      STREAMING: 5,
      DRM: 6,
      PLAYER: 7,
    },
    Code: {
      BAD_HTTP_STATUS: 1001,
      HTTP_ERROR: 1002,
      REQUEST_FILTER_ERROR: 1006,
      OPERATION_ABORTED: 7001,
    },
  });

  /** The abortable operation the fetch plugin is built with. */
  class FakeAbortableOperation<T> {
    readonly promise: Promise<T>;

    private readonly onAbort: () => Promise<void>;

    constructor(promise: Promise<T>, onAbort: () => Promise<void>) {
      this.promise = promise;
      this.onAbort = onAbort;
    }

    abort(): Promise<void> {
      return this.onAbort();
    }
  }

  /** The Player the engine drives; every call goes into `state`. */
  class FakePlayer {
    readonly attached: object[] = [];

    readonly configured: unknown[] = [];

    readonly loaded: Array<{
      readonly uri: string;
      readonly startTime: number;
      readonly mimeType: string;
    }> = [];

    private errorListener:
      ((event: { readonly detail?: unknown }) => void) | null = null;

    constructor() {
      if (state.constructorError !== null) throw state.constructorError;
      state.playerConstructed();
      state.lastPlayer = this;
    }

    attach(mediaElement: object): Promise<void> {
      state.steps.push("attach");
      this.attached.push(mediaElement);
      return state.attachError === null
        ? Promise.resolve()
        : Promise.reject(state.attachError);
    }

    configure(configuration: unknown): boolean {
      state.steps.push("configure");
      this.configured.push(configuration);
      return state.configureResult;
    }

    load(uri: string, startTime: number, mimeType: string): Promise<void> {
      state.steps.push("load");
      this.loaded.push({ uri, startTime, mimeType });
      return state.loadError === null
        ? Promise.resolve()
        : Promise.reject(state.loadError);
    }

    addTextTrackAsync(
      uri: string,
      language: string,
      kind: string,
      mimeType: string,
    ): Promise<unknown> {
      state.steps.push(`addText:${uri}:${language}:${kind}:${mimeType}`);
      return state.textError === null
        ? Promise.resolve({ id: 7 })
        : Promise.reject(state.textError);
    }

    selectTextTrack(track: unknown): void {
      state.steps.push(`selectText:${(track as { id: number }).id}`);
    }

    setTextTrackVisibility(visible: boolean): void {
      state.steps.push(`textVisible:${String(visible)}`);
    }

    destroy(): Promise<void> {
      state.steps.push("destroy");
      return state.destroyError === null
        ? Promise.resolve()
        : Promise.reject(state.destroyError);
    }

    addEventListener(
      type: string,
      listener: (event: { readonly detail?: unknown }) => void,
    ): void {
      if (type === "error") this.errorListener = listener;
    }

    /** Fires an "error" event at the engine, as Shaka does for a failure it finds on its own. */
    emitError(detail: unknown): void {
      if (this.errorListener !== null) this.errorListener({ detail });
    }
  }

  // Shaped like the real bundle: it copies `shaka`'s members onto `exports` itself, with no `default`.
  return {
    util: { Error: Error_, AbortableOperation: FakeAbortableOperation },
    net: {
      NetworkingEngine: {
        PluginPriority: { APPLICATION: 3 },
        registerScheme: jest.fn(),
      },
    },
    polyfill: { installAll: jest.fn() },
    media: { ClosedCaptionParser: { unregisterParser: jest.fn() } },
    Player: FakePlayer,
    state,
  };
});

import shakaBundle from "../../vendor/shaka/shaka-player.hls";
import { releaseShakaMediaElement } from "./shakaGlobals";
import {
  createShakaEngine,
  FAIL_FAST_SEGMENTS,
  failureOf,
  SHAKA_CONFIG,
  shakaErrorFor,
} from "./shakaEngine";
import type { ShakaSchemePlugin } from "./shakaFetch";
import type { StreamFetch, StreamResponse } from "../streamFetch";
import type { EngineFailure, EngineSource } from "./streamEngine";

/** The playlist every test plays, on a reserved example domain. */
const PLAYLIST_URL = "https://media.example/live/master.m3u8";

/** The media element every test plays through; the real one belongs to the platform. */
const MEDIA_ELEMENT = { name: "media element" };

/** The configuration the engine must hand Shaka: Amazon's sample values, with text and captions off. */
const EXPECTED_CONFIG = {
  streaming: {
    lowLatencyMode: false,
    inaccurateManifestTolerance: 0,
    rebufferingGoal: 0.01,
    bufferingGoal: 10,
    bufferBehind: 10,
    alwaysStreamText: false,
    ignoreTextStreamFailures: true,
    retryParameters: { maxAttempts: 3 },
    maxDisabledTime: 0,
  },
  manifest: {
    retryParameters: { maxAttempts: 3 },
    ignoreDrmInfo: true,
    disableThumbnails: true,
    disableIFrames: true,
    ignoreSupplementalCodecs: true,
    raiseFatalErrorOnManifestUpdateRequestFailure: true,
    hls: {
      useSafariBehaviorForLive: false,
      disableClosedCaptionsDetection: true,
      sequenceMode: true,
      ignoreManifestProgramDateTime: true,
    },
  },
};

/** The fake Shaka module the tests drive (see the `jest.mock` call above). */
interface MockShaka {
  readonly net: {
    readonly NetworkingEngine: {
      readonly PluginPriority: { readonly APPLICATION: number };
      readonly registerScheme: jest.Mock;
    };
  };
  readonly polyfill: { readonly installAll: jest.Mock };
  readonly media: {
    readonly ClosedCaptionParser: { readonly unregisterParser: jest.Mock };
  };
  readonly state: MockState;
}

/** What a test can make each step do, and what the engine did. */
interface MockState {
  configureResult: boolean;
  attachError: unknown;
  loadError: unknown;
  destroyError: unknown;
  constructorError: unknown;
  textError: unknown;
  /** The steps the engine took on the player, in order: "attach", "configure", "load", "destroy". */
  steps: string[];
  lastPlayer: MockPlayer | null;
  playerConstructed: jest.Mock;
}

/** A fake Player, with what the engine did to it. */
interface MockPlayer {
  readonly attached: object[];
  readonly configured: unknown[];
  readonly loaded: Array<{
    readonly uri: string;
    readonly startTime: number;
    readonly mimeType: string;
  }>;
  emitError(detail: unknown): void;
}

/** The fake `shaka.util.Error`: what the fetch plugin's errors are built from. */
interface MockShakaError {
  readonly severity: number;
  readonly category: number;
  readonly code: number;
  readonly data: readonly unknown[];
}

/** One `registerScheme` call: scheme, plugin, priority, replace. */
type Registration = readonly [string, ShakaSchemePlugin, number, boolean];

/** A fetch that answered, and what it was asked for. */
interface FakeFeeder {
  readonly fetch: StreamFetch;
  readonly calls: Array<{
    readonly url: string;
    readonly headers: Readonly<Record<string, string>>;
  }>;
}

const shakaMock = shakaBundle as unknown as MockShaka;
const state = shakaMock.state;
const releaseMediaElement = jest.mocked(releaseShakaMediaElement);

beforeEach(() => {
  jest.clearAllMocks();
  state.configureResult = true;
  state.attachError = null;
  state.loadError = null;
  state.destroyError = null;
  state.constructorError = null;
  state.textError = null;
  state.steps = [];
  state.lastPlayer = null;
});

/** A fetch that answers 200 with an empty body and records what it was asked for. */
function fakeFeederFetch(): FakeFeeder {
  const calls: FakeFeeder["calls"] = [];
  const fetch: StreamFetch = (url, init) => {
    calls.push({ url, headers: init.headers });
    return Promise.resolve({
      ok: true,
      status: 200,
      arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
    } as unknown as StreamResponse);
  };
  return { fetch, calls };
}

/** A source for the app's own server, fetched with the given fetcher. */
function sourceWith(fetch: StreamFetch): EngineSource {
  return {
    playlistUrl: PLAYLIST_URL,
    headers: { "X-Synthetic": "test" },
    fetch,
  };
}

/** A source nothing is expected to fetch from. */
function quietSource(): EngineSource {
  return sourceWith(fakeFeederFetch().fetch);
}

/** The fake Player the last engine made; throws when no engine has made one. */
function currentPlayer(): MockPlayer {
  if (state.lastPlayer === null) throw new Error("no engine made a player");
  return state.lastPlayer;
}

/** Where a mock's nth call sits in the order Jest records for the whole test. */
function callOrder(mock: jest.Mock, index: number): number {
  const orders = mock.mock.invocationCallOrder;
  return index < orders.length ? orders[index] : -1;
}

/** The plugin the engine registered for a scheme, as Shaka would call it. */
function pluginFor(scheme: string): ShakaSchemePlugin {
  const registrations = shakaMock.net.NetworkingEngine.registerScheme.mock
    .calls as unknown as Registration[];
  const registration = registrations.find((entry) => entry[0] === scheme);
  if (registration === undefined) {
    throw new Error(`no fetch plugin was registered for ${scheme}`);
  }
  return registration[1];
}

/** Reads a thrown error as the fake `shaka.util.Error` it is. */
function asShakaError(error: Error): MockShakaError {
  return error as unknown as MockShakaError;
}

describe("failureOf", () => {
  it("reads a network failure as a stream failure with its code", () => {
    expect(failureOf({ code: 1001, category: 1 })).toEqual({
      kind: "stream",
      code: 1001,
    });
  });

  it("reads a manifest failure as a stream failure with its code", () => {
    expect(failureOf({ code: 4000, category: 4 })).toEqual({
      kind: "stream",
      code: 4000,
    });
  });

  it("reads any other category as a player failure", () => {
    expect(failureOf({ code: 3016, category: 3 })).toEqual({
      kind: "player",
      code: 3016,
    });
  });

  it("ignores fields that are not numbers", () => {
    expect(failureOf({ code: "1001", category: "1" })).toEqual({
      kind: "player",
      code: null,
    });
  });

  it("reduces anything else to a player failure without a code", () => {
    const playedUrl = "https://media.example/x?api_key=synthetic";
    const values = [null, undefined, "boom", 42, new Error(playedUrl)];
    for (const value of values) {
      expect(failureOf(value)).toEqual({ kind: "player", code: null });
    }
  });

  describe("the HTTP status of a bad-status failure (Fire's PlayerFailure: the code and the status, never a URL or message)", () => {
    const bad = (data: unknown) => ({ code: 1001, category: 1, data });

    it("is the whole number at index 1 of the data of a BAD_HTTP_STATUS error, and nothing else of it", () => {
      const failure = failureOf(
        bad(["https://media.example/x?api_key=SECRET", 403, "body SECRET", {}]),
      );
      expect(failure).toEqual({ kind: "stream", code: 1001, httpStatus: 403 });
      expect(JSON.stringify(failure)).not.toMatch(/SECRET|media\.example/);
    });

    it("reads our own plugin's shape too: an empty uri then the status", () => {
      expect(failureOf(bad(["", 404]))).toEqual({
        kind: "stream",
        code: 1001,
        httpStatus: 404,
      });
    });

    it("is left out for any other code, even one with data", () => {
      expect(failureOf({ code: 1002, category: 1, data: ["", 403] })).toEqual({
        kind: "stream",
        code: 1002,
      });
    });

    it("is left out when the status is not a whole number from 100 to 599, or the data is not an array", () => {
      for (const data of [
        ["", "403"],
        ["", 403.5],
        ["", 99],
        ["", 600],
        ["", Number.NaN],
        ["", null],
        ["only one"],
        "403",
        { 1: 403 },
        undefined,
        null,
      ]) {
        expect(failureOf(bad(data))).toEqual({ kind: "stream", code: 1001 });
      }
    });

    it("survives a data getter that throws", () => {
      const hostile = {
        code: 1001,
        category: 1,
        get data(): unknown {
          throw new Error("no");
        },
      };
      expect(() => failureOf(hostile)).not.toThrow();
      expect(failureOf(hostile)).toEqual({ kind: "stream", code: 1001 });
    });
  });

  it("never reads anything but code and category", () => {
    const hostile = {
      get message(): string {
        throw new Error("message must not be read");
      },
      get data(): unknown {
        throw new Error("data must not be read");
      },
      get toString(): string {
        throw new Error("toString must not be read");
      },
    };
    expect(() => failureOf(hostile)).not.toThrow();
    expect(failureOf(hostile)).toEqual({ kind: "player", code: null });
  });
});

describe("shakaErrorFor", () => {
  it("builds a network error for a bad status, carrying no URL; critical unless a retry could help", () => {
    const error = asShakaError(shakaErrorFor({ kind: "status", status: 404 }));
    expect({
      severity: error.severity,
      category: error.category,
      code: error.code,
    }).toEqual({ severity: 2, category: 1, code: 1001 });
    expect(error.data).toEqual(["", 404]);
    const severityOf = (status: number): number =>
      asShakaError(shakaErrorFor({ kind: "status", status })).severity;
    for (const status of [400, 401, 403, 404, 410, 451]) {
      expect(severityOf(status)).toBe(2);
    }
    for (const status of [408, 429, 500, 502, 503]) {
      expect(severityOf(status)).toBe(1);
    }
  });

  it("builds a recoverable network error for a lost request", () => {
    const error = asShakaError(shakaErrorFor({ kind: "network" }));
    expect({
      severity: error.severity,
      category: error.category,
      code: error.code,
    }).toEqual({ severity: 1, category: 1, code: 1002 });
    expect(error.data).toEqual([""]);
  });

  it("builds a critical network error for a refused request", () => {
    const error = asShakaError(shakaErrorFor({ kind: "refused" }));
    expect({
      severity: error.severity,
      category: error.category,
      code: error.code,
    }).toEqual({ severity: 2, category: 1, code: 1006 });
    expect(error.data).toEqual([""]);
  });

  it("builds a critical player error for an aborted operation", () => {
    const error = asShakaError(shakaErrorFor({ kind: "aborted" }));
    expect({
      severity: error.severity,
      category: error.category,
      code: error.code,
    }).toEqual({ severity: 2, category: 7, code: 7001 });
    expect(error.data).toEqual([]);
  });
});

describe("createShakaEngine", () => {
  // The globals are installed once per module load, so this test loads its own copy of the engine and its mocks.
  it("installs the globals and the caption-parser settings once, before making a player", () => {
    jest.isolateModules(() => {
      /* eslint-disable @typescript-eslint/no-var-requires */
      const fresh = require("../../vendor/shaka/shaka-player.hls") as MockShaka;
      const globals = require("./shakaGlobals") as {
        installShakaGlobals: jest.Mock;
        setShakaMediaElement: jest.Mock;
      };
      const engine = require("./shakaEngine") as {
        createShakaEngine: typeof createShakaEngine;
      };
      /* eslint-enable @typescript-eslint/no-var-requires */
      engine.createShakaEngine({ name: "first" }, quietSource());
      engine.createShakaEngine({ name: "second" }, quietSource());

      const unregister = fresh.media.ClosedCaptionParser.unregisterParser;
      const install = callOrder(globals.installShakaGlobals, 0);
      const setElement = callOrder(globals.setShakaMediaElement, 0);
      const polyfills = callOrder(fresh.polyfill.installAll, 0);
      const mp4 = callOrder(unregister, 0);
      const mp2t = callOrder(unregister, 1);

      expect(globals.installShakaGlobals).toHaveBeenCalledTimes(1);
      expect(fresh.polyfill.installAll).toHaveBeenCalledTimes(1);
      expect(unregister).toHaveBeenNthCalledWith(1, "video/mp4");
      expect(unregister).toHaveBeenNthCalledWith(2, "video/mp2t");
      expect(install).toBeLessThan(setElement);
      expect(setElement).toBeLessThan(polyfills);
      expect(polyfills).toBeLessThan(mp4);
      expect(mp4).toBeLessThan(mp2t);

      // Every engine sets the media element before Shaka's support checks can run, that is, before it makes a player.
      const setOrders = globals.setShakaMediaElement.mock.invocationCallOrder;
      const constructionOrders =
        fresh.state.playerConstructed.mock.invocationCallOrder;
      expect(setOrders).toHaveLength(2);
      expect(setOrders[0]).toBeLessThan(constructionOrders[0]);
      expect(setOrders[1]).toBeLessThan(constructionOrders[1]);
    });
  });

  it("registers the app's fetcher for http and https, for the new engine each time", () => {
    createShakaEngine({ name: "first" }, quietSource());
    createShakaEngine({ name: "second" }, quietSource());

    const register = shakaMock.net.NetworkingEngine.registerScheme;
    expect(register).toHaveBeenCalledTimes(4);
    expect(register).toHaveBeenCalledWith("http", expect.anything(), 3, false);
    expect(register).toHaveBeenCalledWith("https", expect.anything(), 3, false);
    expect(shakaMock.net.NetworkingEngine.PluginPriority.APPLICATION).toBe(3);
  });

  it("keeps each engine's requests on its own fetch while two are up, at a cut", async () => {
    const old = fakeFeederFetch();
    const next = fakeFeederFetch();
    const at = (item: string) => `https://media.example/Videos/${item}/`;
    const first = createShakaEngine(MEDIA_ELEMENT, {
      ...sourceWith(old.fetch),
      playlistUrl: `${at("old")}master.m3u8`,
    });
    createShakaEngine(
      { name: "second" },
      {
        ...sourceWith(next.fetch),
        playlistUrl: `${at("next")}master.m3u8`,
      },
    );

    for (const uri of [`${at("old")}0.ts`, `${at("next")}0.ts`]) {
      await pluginFor("http")(uri, { uris: [uri] }, 1).promise;
    }

    expect(old.calls.map((c) => c.url)).toEqual([`${at("old")}0.ts`]);
    expect(next.calls.map((c) => c.url)).toEqual([`${at("next")}0.ts`]);

    // Once the old one is destroyed its plugin is out: even its own folder goes to the one left.
    await first.destroy();
    const late = `${at("old")}1.ts`;
    await pluginFor("http")(late, { uris: [late] }, 1).promise;
    expect(old.calls).toHaveLength(1);
    expect(next.calls.map((c) => c.url)).toContain(late);
  });

  it("gives a folder two engines share to the newest, as when one item follows itself", async () => {
    const old = fakeFeederFetch();
    const next = fakeFeederFetch();
    const playlistUrl = "https://media.example/Videos/same/master.m3u8";
    createShakaEngine(MEDIA_ELEMENT, { ...sourceWith(old.fetch), playlistUrl });
    createShakaEngine(
      { name: "second" },
      { ...sourceWith(next.fetch), playlistUrl },
    );

    const uri = "https://media.example/Videos/same/0.ts";
    await pluginFor("http")(uri, { uris: [uri] }, 1).promise;

    expect(old.calls).toEqual([]);
    expect(next.calls.map((c) => c.url)).toEqual([uri]);
  });

  it("fetches through the app's own fetch and headers", async () => {
    const feeder = fakeFeederFetch();
    const source = sourceWith(feeder.fetch);
    createShakaEngine(MEDIA_ELEMENT, source);

    const uri = "https://media.example/live/segment-0.ts";
    const response = await pluginFor("http")(uri, { uris: [uri] }, 1).promise;

    expect(feeder.calls).toEqual([{ url: uri, headers: source.headers }]);
    expect(response.uri).toBe(uri);
  });

  it("refuses a request to another origin", async () => {
    createShakaEngine(MEDIA_ELEMENT, quietSource());

    const uri = "https://other.example/live/segment-0.ts";
    await expect(
      pluginFor("http")(uri, { uris: [uri] }, 1).promise,
    ).rejects.toMatchObject({ severity: 2, category: 1, code: 1006 });
  });

  it("attaches, configures and loads, then resolves nothing", async () => {
    const engine = createShakaEngine(MEDIA_ELEMENT, quietSource());

    await expect(engine.load(12)).resolves.toBeNull();

    const played = currentPlayer();
    expect(state.steps).toEqual(["attach", "configure", "load"]);
    expect(played.attached).toEqual([MEDIA_ELEMENT]);
    expect(played.configured).toEqual([EXPECTED_CONFIG]);
    expect(played.loaded).toEqual([
      {
        uri: PLAYLIST_URL,
        startTime: 12,
        mimeType: "application/x-mpegurl",
      },
    ]);
  });

  it("fails as a player failure when Shaka rejects a configuration key", async () => {
    state.configureResult = false;
    const engine = createShakaEngine(MEDIA_ELEMENT, quietSource());

    await expect(engine.load(0)).resolves.toEqual({
      kind: "player",
      code: null,
    });
    expect(state.steps).toEqual(["attach", "configure"]);
  });

  it("reports a failed attach with Shaka's own numbers", async () => {
    state.attachError = { code: 7000, category: 7 };
    const engine = createShakaEngine(MEDIA_ELEMENT, quietSource());

    await expect(engine.load(0)).resolves.toEqual({
      kind: "player",
      code: 7000,
    });
    expect(state.steps).toEqual(["attach"]);
  });

  it("reports a failed load as a stream failure", async () => {
    state.loadError = { code: 1001, category: 1 };
    const engine = createShakaEngine(MEDIA_ELEMENT, quietSource());

    await expect(engine.load(0)).resolves.toEqual({
      kind: "stream",
      code: 1001,
    });
    expect(state.steps).toEqual(["attach", "configure", "load"]);
  });

  it("does not load a second time", async () => {
    const engine = createShakaEngine(MEDIA_ELEMENT, quietSource());

    await expect(engine.load(0)).resolves.toBeNull();
    await expect(engine.load(0)).resolves.toEqual({
      kind: "player",
      code: null,
    });
    expect(state.steps).toEqual(["attach", "configure", "load"]);
  });

  it("fails every load when the platform refuses to make a player", async () => {
    state.constructorError = new Error("the platform refused");
    const engine = createShakaEngine(MEDIA_ELEMENT, quietSource());

    await expect(engine.load(0)).resolves.toEqual({
      kind: "player",
      code: null,
    });
    await expect(engine.destroy()).resolves.toBeUndefined();
    expect(state.playerConstructed).not.toHaveBeenCalled();
  });
});

describe("onError", () => {
  it("hands a Shaka error event to every listener, past one that throws", () => {
    const engine = createShakaEngine(MEDIA_ELEMENT, quietSource());
    const first: EngineFailure[] = [];
    const second: EngineFailure[] = [];
    engine.onError((failure) => first.push(failure));
    engine.onError(() => {
      throw new Error("this listener is broken");
    });
    engine.onError((failure) => second.push(failure));

    currentPlayer().emitError({ code: 1002, category: 1 });

    expect(first).toEqual([{ kind: "stream", code: 1002 }]);
    expect(second).toEqual([{ kind: "stream", code: 1002 }]);
  });

  it("reports every error event, recoverable ones too: an on-demand stream stops after one", () => {
    const engine = createShakaEngine(MEDIA_ELEMENT, quietSource());
    const seen: EngineFailure[] = [];
    engine.onError((failure) => seen.push(failure));

    currentPlayer().emitError({ code: 1001, category: 1, severity: 1 });
    currentPlayer().emitError({ code: 1002, category: 1, severity: 2 });
    currentPlayer().emitError({ code: 3016, category: 3 });
    expect(seen).toEqual([
      { kind: "stream", code: 1001 },
      { kind: "stream", code: 1002 },
      { kind: "player", code: 3016 },
    ]);
  });

  it("stops reporting once the engine is destroyed", async () => {
    const engine = createShakaEngine(MEDIA_ELEMENT, quietSource());
    const seen: EngineFailure[] = [];
    engine.onError((failure) => seen.push(failure));

    await engine.destroy();
    currentPlayer().emitError({ code: 1002, category: 1 });

    expect(seen).toEqual([]);
  });
});

describe("a first segment's failure fails the tune at once (FAIL_FAST_SEGMENTS)", () => {
  const SEGMENT_URL = "https://media.example/live/segment-0.mp4";
  const PLAYLIST = "https://media.example/live/main.m3u8";

  /** A fetch that answers every request with `status` (a non-ok response when it is not 200). */
  const answering =
    (status: number): StreamFetch =>
    () =>
      Promise.resolve({
        ok: status === 200,
        status,
        arrayBuffer: () =>
          status === 200
            ? Promise.resolve(new ArrayBuffer(0))
            : Promise.reject(new Error("no body")),
      } as unknown as StreamResponse);

  const ask = async (uri: string, type: number): Promise<void> => {
    await pluginFor("http")(uri, { uris: [uri] }, type).promise.catch(
      () => undefined,
    );
  };

  const engineFor = (fetch: StreamFetch) => {
    const engine = createShakaEngine(MEDIA_ELEMENT, sourceWith(fetch));
    const seen: EngineFailure[] = [];
    engine.onError((failure) => seen.push(failure));
    return { engine, seen };
  };

  it("is three segment requests", () => {
    expect(FAIL_FAST_SEGMENTS).toBe(3);
  });

  it("reports a server error on a first segment at once, with its status, and ignores Shaka's later events for that engine", async () => {
    const { seen } = engineFor(answering(500));
    await ask(SEGMENT_URL, 1);
    expect(seen).toEqual([{ kind: "stream", code: null, httpStatus: 500 }]);
    // Shaka's own retries and its eventual error event are not reported again.
    await ask(SEGMENT_URL, 1);
    currentPlayer().emitError({ code: 1001, category: 1, severity: 2 });
    expect(seen).toHaveLength(1);
  });

  it("a 404 and a 502 are reported too", async () => {
    for (const status of [404, 502]) {
      jest.clearAllMocks();
      const { seen } = engineFor(answering(status));
      await ask(SEGMENT_URL, 1);
      expect(seen).toEqual([
        { kind: "stream", code: null, httpStatus: status },
      ]);
    }
  });

  it("a 401, a 403, a 408 and a 429 are left to Shaka, as before", async () => {
    for (const status of [401, 403, 408, 429]) {
      jest.clearAllMocks();
      const { seen } = engineFor(answering(status));
      await ask(SEGMENT_URL, 1);
      expect(seen).toEqual([]);
    }
  });

  it("a request that throws (no answer, a timeout) is left to Shaka, as before", async () => {
    const { seen } = engineFor(() => Promise.reject(new Error("no answer")));
    await ask(SEGMENT_URL, 1);
    expect(seen).toEqual([]);
  });

  it("a playlist and a subtitle are not first segments", async () => {
    const source: EngineSource = {
      ...sourceWith(answering(500)),
      subtitle: {
        url: "https://media.example/live/Stream.vtt",
        language: null,
      },
    } as EngineSource;
    const engine = createShakaEngine(MEDIA_ELEMENT, source);
    const seen: EngineFailure[] = [];
    engine.onError((failure) => seen.push(failure));
    await ask(PLAYLIST, 0);
    await ask("https://media.example/live/Stream.vtt", 1);
    expect(seen).toEqual([]);
  });

  it("only the first three segment requests count: a later failure is Shaka's", async () => {
    let n = 0;
    const { seen } = engineFor(() =>
      answering(++n <= 3 ? 200 : 500)("", {} as never),
    );
    for (let i = 0; i < 5; i++) {
      await ask(`https://media.example/live/segment-${i}.mp4`, 1);
    }
    expect(seen).toEqual([]);
  });

  it("Shaka's own retries of one segment do not use up the window: a different segment after them is still a first one", async () => {
    let n = 0;
    // The first segment answers 429 (left to Shaka) three times, as its retries; then the next URI fails with a 500.
    const { seen } = engineFor((url) =>
      answering(url.endsWith("a.mp4") && ++n <= 3 ? 429 : 500)(
        url,
        {} as never,
      ),
    );
    for (let i = 0; i < 3; i++)
      await ask("https://media.example/live/a.mp4", 1);
    expect(seen).toEqual([]);
    await ask("https://media.example/live/b.mp4", 1);
    expect(seen).toEqual([{ kind: "stream", code: null, httpStatus: 500 }]);
  });

  it("a playlist answered with a server error is a recoverable bad-status error for Shaka, as the thrown one was (retried the same way)", async () => {
    engineFor(answering(500));
    const error = await pluginFor("http")(
      PLAYLIST,
      { uris: [PLAYLIST] },
      0,
    ).promise.then(
      () => null,
      (e: Error) => asShakaError(e),
    );
    expect(error).toMatchObject({ severity: 1, category: 1, code: 1001 });
    expect(failureOf({ ...error, data: ["x", 500] })).toEqual({
      kind: "stream",
      code: 1001,
      httpStatus: 500,
    });
  });

  it("a failure on the third segment request is still reported", async () => {
    let n = 0;
    const { seen } = engineFor(() =>
      answering(++n < 3 ? 200 : 500)("", {} as never),
    );
    for (let i = 0; i < 3; i++) {
      await ask(`https://media.example/live/segment-${i}.mp4`, 1);
    }
    expect(seen).toEqual([{ kind: "stream", code: null, httpStatus: 500 }]);
  });

  it("a good first segment reports nothing, and Shaka's own events are reported as ever", async () => {
    const { seen } = engineFor(answering(200));
    await ask(SEGMENT_URL, 1);
    expect(seen).toEqual([]);
    currentPlayer().emitError({ code: 1002, category: 1 });
    expect(seen).toEqual([{ kind: "stream", code: 1002 }]);
  });

  describe("the window closes when the picture plays", () => {
    /** A media element that keeps its listeners, as the platform's player does. */
    function listeningElement() {
      const listeners = new Map<string, Set<() => void>>();
      return {
        added: [] as string[],
        removed: [] as string[],
        addEventListener(type: string, l: () => void) {
          this.added.push(type);
          listeners.set(type, (listeners.get(type) ?? new Set()).add(l));
        },
        removeEventListener(type: string, l: () => void) {
          this.removed.push(type);
          listeners.get(type)?.delete(l);
        },
        emit(type: string) {
          listeners.get(type)?.forEach((l) => l());
        },
        count(type: string) {
          return listeners.get(type)?.size ?? 0;
        },
      };
    }

    it("a segment that fails after the picture plays is Shaka's, though fewer than three were asked", async () => {
      const element = listeningElement();
      let fail = false;
      const engine = createShakaEngine(element, {
        ...sourceWith((() =>
          answering(fail ? 500 : 200)("", {} as never)) as StreamFetch),
      });
      const seen: EngineFailure[] = [];
      engine.onError((f) => seen.push(f));
      await engine.load(0);
      await ask("https://media.example/live/segment-0.mp4", 1);
      element.emit("playing");
      fail = true;
      await ask("https://media.example/live/segment-1.mp4", 1);
      expect(seen).toEqual([]);
    });

    it("before the picture plays the same failure is reported", async () => {
      const element = listeningElement();
      const engine = createShakaEngine(element, sourceWith(answering(500)));
      const seen: EngineFailure[] = [];
      engine.onError((f) => seen.push(f));
      await engine.load(0);
      await ask("https://media.example/live/segment-1.mp4", 1);
      expect(seen).toEqual([{ kind: "stream", code: null, httpStatus: 500 }]);
    });

    it("adds one listener at load and takes exactly that one back at destroy, so a reused player keeps none of it", async () => {
      const element = listeningElement();
      const engine = createShakaEngine(element, quietSource());
      await engine.load(0);
      expect(element.added).toEqual(["playing"]);
      expect(element.count("playing")).toBe(1);
      await engine.destroy();
      await engine.destroy();
      expect(element.removed).toEqual(["playing"]);
      expect(element.count("playing")).toBe(0);
    });

    it("an engine destroyed before its load registers nothing and removes nothing", async () => {
      const element = listeningElement();
      const engine = createShakaEngine(element, quietSource());
      await engine.destroy();
      await engine.load(0);
      expect(element.added).toEqual([]);
      expect(element.removed).toEqual([]);
    });

    it("a load that fails leaves no listener once the engine is destroyed", async () => {
      state.loadError = { code: 1001, category: 1 };
      const element = listeningElement();
      const engine = createShakaEngine(element, quietSource());
      await expect(engine.load(0)).resolves.toMatchObject({ kind: "stream" });
      await engine.destroy();
      expect(element.count("playing")).toBe(0);
    });

    it("an engine that could not make a player registers nothing", async () => {
      state.constructorError = new Error("no player");
      const element = listeningElement();
      const engine = createShakaEngine(element, quietSource());
      await engine.load(0);
      expect(element.added).toEqual([]);
    });

    it("with the window off (0 segments) it does not touch the element at all", async () => {
      const element = listeningElement();
      const engine = createShakaEngine(element, quietSource(), {
        failFastSegments: 0,
      });
      await engine.load(0);
      await engine.destroy();
      expect(element.added).toEqual([]);
      expect(element.removed).toEqual([]);
    });

    it("an addEventListener that throws does not make the load fail", async () => {
      const element = {
        addEventListener: () => {
          throw new Error("platform");
        },
        removeEventListener: () => {
          throw new Error("platform");
        },
      };
      const engine = createShakaEngine(element, quietSource());
      await expect(engine.load(0)).resolves.toBeNull();
      await expect(engine.destroy()).resolves.toBeUndefined();
    });

    it("a playing event left over from the previous stream, before this one has had a segment answered, does not close the window", async () => {
      const element = listeningElement();
      const engine = createShakaEngine(element, sourceWith(answering(500)));
      const seen: EngineFailure[] = [];
      engine.onError((f) => seen.push(f));
      await engine.load(0);
      element.emit("playing");
      await ask("https://media.example/live/segment-0.mp4", 1);
      expect(seen).toEqual([{ kind: "stream", code: null, httpStatus: 500 }]);
    });

    it("two engines on one element: destroying the first takes only its own listener, and the second still closes its window when it plays", async () => {
      const element = listeningElement();
      const first = createShakaEngine(element, quietSource());
      await first.load(0);
      jest.clearAllMocks();
      let fail = false;
      const second = createShakaEngine(
        element,
        sourceWith(((u: string) =>
          answering(fail ? 500 : 200)(u, {} as never)) as StreamFetch),
      );
      const seen: EngineFailure[] = [];
      second.onError((f) => seen.push(f));
      await second.load(0);
      await first.destroy();
      expect(element.count("playing")).toBe(1);
      await ask("https://media.example/live/segment-0.mp4", 1);
      element.emit("playing");
      fail = true;
      await ask("https://media.example/live/segment-1.mp4", 1);
      expect(seen).toEqual([]);
    });

    it("a failure that was in flight when the picture played is Shaka's", async () => {
      const element = listeningElement();
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      const engine = createShakaEngine(
        element,
        sourceWith(async (url) => {
          if (url.endsWith("segment-0.mp4"))
            return answering(200)(url, {} as never);
          await gate;
          return answering(500)(url, {} as never);
        }),
      );
      const seen: EngineFailure[] = [];
      engine.onError((f) => seen.push(f));
      await engine.load(0);
      await ask("https://media.example/live/segment-0.mp4", 1);
      const asked = ask("https://media.example/live/segment-1.mp4", 1);
      // The picture plays while the second request is still in flight.
      element.emit("playing");
      release();
      await asked;
      expect(seen).toEqual([]);
    });

    it("a player with no event listeners is no problem", async () => {
      const engine = createShakaEngine(MEDIA_ELEMENT, quietSource());
      await expect(engine.load(0)).resolves.toBeNull();
    });
  });

  it("still hands the answer to Shaka, so its own handling is unchanged", async () => {
    engineFor(answering(500));
    await expect(
      pluginFor("http")(SEGMENT_URL, { uris: [SEGMENT_URL] }, 1).promise,
    ).rejects.toMatchObject({ code: 1001 });
  });
});

describe("destroy", () => {
  it("destroys the player once and releases the media element", async () => {
    const engine = createShakaEngine(MEDIA_ELEMENT, quietSource());
    await engine.load(0);

    await engine.destroy();
    await engine.destroy();

    const destroys = state.steps.filter((step) => step === "destroy");
    expect(destroys).toHaveLength(1);
    expect(releaseMediaElement).toHaveBeenCalledTimes(1);
    expect(releaseMediaElement).toHaveBeenCalledWith(MEDIA_ELEMENT);
  });

  it("gives every caller the same teardown, so a later caller waits for Shaka to finish", async () => {
    const engine = createShakaEngine(MEDIA_ELEMENT, quietSource());
    const first = engine.destroy();
    const second = engine.destroy();
    expect(second).toBe(first);
    let done = false;
    void second.then(() => {
      done = true;
    });
    expect(done).toBe(false);
    await first;
    expect(done).toBe(true);
    expect(releaseMediaElement).toHaveBeenCalledTimes(1);
  });

  it("does not reject when Shaka's teardown does", async () => {
    state.destroyError = new Error("teardown failed");
    const engine = createShakaEngine(MEDIA_ELEMENT, quietSource());

    await expect(engine.destroy()).resolves.toBeUndefined();
    expect(state.steps).toEqual(["destroy"]);
    expect(releaseMediaElement).toHaveBeenCalledWith(MEDIA_ELEMENT);
  });
});

describe("a first setup that throws", () => {
  it("is tried again in full by the next engine, not left half done", () => {
    jest.isolateModules(() => {
      /* eslint-disable @typescript-eslint/no-var-requires */
      const fresh = require("../../vendor/shaka/shaka-player.hls") as MockShaka;
      const globals = require("./shakaGlobals") as {
        installShakaGlobals: jest.Mock;
      };
      const engine = require("./shakaEngine") as {
        createShakaEngine: typeof createShakaEngine;
      };
      /* eslint-enable @typescript-eslint/no-var-requires */
      fresh.polyfill.installAll.mockImplementationOnce(() => {
        throw new Error("polyfill failed");
      });
      expect(() =>
        engine.createShakaEngine(MEDIA_ELEMENT, quietSource()),
      ).toThrow();
      engine.createShakaEngine(MEDIA_ELEMENT, quietSource());
      expect(globals.installShakaGlobals).toHaveBeenCalledTimes(2);
      expect(fresh.polyfill.installAll).toHaveBeenCalledTimes(2);
    });
  });
});

describe("a subtitle (#88)", () => {
  const subtitled = (): EngineSource => ({
    ...quietSource(),
    subtitle: {
      url: "https://media.example/Videos/x/s/Subtitles/3/0/Stream.vtt",
      language: null,
    },
  });

  it("is added after the stream loads, selected and made visible", async () => {
    const engine = createShakaEngine(MEDIA_ELEMENT, subtitled());
    await expect(engine.load(0)).resolves.toBeNull();
    expect(state.steps).toEqual([
      "attach",
      "configure",
      "load",
      "addText:https://media.example/Videos/x/s/Subtitles/3/0/Stream.vtt:und:subtitles:text/vtt",
      "selectText:7",
      "textVisible:true",
    ]);
  });

  it("that fails does not fail the tune", async () => {
    state.textError = new Error("synthetic");
    const engine = createShakaEngine(MEDIA_ELEMENT, subtitled());
    await expect(engine.load(0)).resolves.toBeNull();
    expect(state.steps).not.toContain("selectText:7");
  });

  it("is not shown when the media package's logging cannot be turned down", async () => {
    const { quietPlatformLogs } = jest.requireMock<{
      quietPlatformLogs: jest.Mock;
    }>("./platformLogging");
    quietPlatformLogs.mockReturnValueOnce(false);
    const engine = createShakaEngine(MEDIA_ELEMENT, subtitled());
    await expect(engine.load(0)).resolves.toBeNull();
    expect(state.steps.some((s) => s.startsWith("addText"))).toBe(false);
  });

  it("is not asked for when the source has none", async () => {
    const engine = createShakaEngine(MEDIA_ELEMENT, quietSource());
    await engine.load(0);
    expect(state.steps.some((s) => s.startsWith("addText"))).toBe(false);
  });

  // #182: LiveScreen stops the player when the engine reports a failure, because Shaka does not retry an on-demand
  // stream after an error event: its default streaming.failureCallback retries only a LIVE manifest (read in the vendored
  // build). A retrying failureCallback of our own would change that, and the stop with it.
  it("sets no failureCallback of its own, so Shaka's default (retry live only) applies to this on-demand app", () => {
    expect(SHAKA_CONFIG.streaming).not.toHaveProperty("failureCallback");
    expect(SHAKA_CONFIG.manifest).not.toHaveProperty("failureCallback");
  });
});
