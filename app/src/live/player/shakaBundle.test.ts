// The vendored Shaka build (src/vendor/shaka) and the globals the app installs for it. Node's `fs`, `path` and
// `crypto` are used through `requireActual`, so the app's type-check does not pull in Node's globals.
const fs = jest.requireActual<{
  readFileSync(file: string, encoding?: "utf8"): string & Uint8Array;
}>("fs");
const path = jest.requireActual<{ join(...parts: string[]): string }>("path");
const nodeCrypto = jest.requireActual<{
  createHash(algorithm: "sha256"): {
    update(data: Uint8Array): { digest(encoding: "hex"): string };
  };
}>("crypto");

jest.mock("@amazon-devices/react-native-w3cmedia", () => {
  class HTMLMediaElement {}
  return {
    HTMLMediaElement,
    MediaSource: { name: "MediaSource" },
    TextDecoder: { name: "TextDecoder" },
    VTTCue: { name: "VTTCue" },
    // Has a getRandomValues, so a test can tell the platform object from the app's own crypto made from it.
    WebCrypto: {
      subtle: { name: "platformSubtle" },
      randomUUID: () => "uuid",
      getRandomValues: () => undefined,
    },
    decodingInfo: () => undefined,
    requestMediaKeySystemAccess: () => undefined,
  };
});

const vendor = path.join(__dirname, "..", "..", "vendor", "shaka");
const bundlePath = path.join(vendor, "shaka-player.hls.js");

interface ShakaLike {
  readonly net: {
    readonly NetworkingEngine: {
      readonly RequestType: {
        readonly MANIFEST: number;
        readonly SEGMENT: number;
      };
    };
  };
  readonly Player: new () => {
    configure(config: object | string, value?: unknown): boolean;
    load(uri: string): Promise<unknown>;
    destroy(): Promise<unknown>;
  };
}

interface CueLike {
  readonly text: {
    readonly Cue: new (
      start: number,
      end: number,
      payload: string,
    ) => { line: number | null };
    readonly SimpleTextDisplayer: new (
      media: object,
      label: string,
    ) => { append(cues: readonly object[]): void };
  };
}

describe("the vendored Shaka build", () => {
  it("is the build VENDOR.md records", () => {
    const recorded = /^bundle-sha256: ([0-9a-f]{64})$/m.exec(
      fs.readFileSync(path.join(vendor, "VENDOR.md"), "utf8"),
    );
    expect(recorded).not.toBeNull();
    const actual = nodeCrypto
      .createHash("sha256")
      .update(fs.readFileSync(bundlePath))
      .digest("hex");
    expect(actual).toBe(recorded?.[1]);
  });

  it("has the type file VENDOR.md records", () => {
    const recorded = /^dts-sha256: ([0-9a-f]{64})$/m.exec(
      fs.readFileSync(path.join(vendor, "VENDOR.md"), "utf8"),
    );
    expect(recorded).not.toBeNull();
    const actual = nodeCrypto
      .createHash("sha256")
      .update(fs.readFileSync(path.join(vendor, "shaka-player.hls.d.ts")))
      .digest("hex");
    expect(actual).toBe(recorded?.[1]);
  });

  it("is loaded by the engine only after the globals it reads while loading are installed", async () => {
    // As on the device: a plain navigator with no userAgent. The bundle reads navigator.userAgent as it loads, so
    // loading it with the engine module, before the install, threw on the stick ("Cannot read property 'includes'
    // of undefined") at the first tune.
    await withGlobals({ navigator: { product: "ReactNative" } }, () => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const engine = require("./shakaEngine") as {
        shakaErrorFor(failure: { kind: "network" }): unknown;
      };
      const g = globalThis as unknown as Record<string, unknown>;
      expect(
        (g.navigator as Record<string, unknown>).userAgent,
      ).toBeUndefined();
      // The first use loads the bundle, after the install.
      const error = engine.shakaErrorFor({ kind: "network" }) as {
        category: number;
        code: number;
      };
      expect([error.category, error.code]).toEqual([1, 1002]);
      expect((g.navigator as Record<string, unknown>).userAgent).toBe(
        "AFTCA001",
      );
    });
  });

  it("loads and prints nothing, even for a bad configuration or a failed load", async () => {
    const methods = [
      "log",
      "info",
      "warn",
      "error",
      "debug",
      "trace",
      "dir",
      "table",
      "assert",
    ] as const;
    const spies = methods.map((m) =>
      jest.spyOn(console, m).mockImplementation(() => undefined),
    );
    const g = globalThis as unknown as Record<string, unknown>;
    try {
      // As on the device: no window listeners and a plain navigator until the app's install fills them.
      await withGlobals(
        {
          addEventListener: undefined,
          removeEventListener: undefined,
          navigator: { product: "ReactNative" },
        },
        async (m) => {
          m.installShakaGlobals();
          const shaka = jest.requireActual<ShakaLike>(bundlePath);
          const player = new shaka.Player();
          // The fetch plugin's request types are this build's own numbers.
          const { MANIFEST_REQUEST, SEGMENT_REQUEST } = jest.requireActual<{
            MANIFEST_REQUEST: number;
            SEGMENT_REQUEST: number;
          }>("./shakaFetch");
          expect(shaka.net.NetworkingEngine.RequestType.MANIFEST).toBe(
            MANIFEST_REQUEST,
          );
          expect(shaka.net.NetworkingEngine.RequestType.SEGMENT).toBe(
            SEGMENT_REQUEST,
          );
          // The app's own configuration is one this build knows, every key of it (a renamed key would fail every tune).
          const { SHAKA_CONFIG } = jest.requireActual<{
            SHAKA_CONFIG: object;
          }>("./shakaEngine");
          expect(player.configure(SHAKA_CONFIG)).toBe(true);
          // The unpatched build reports an unknown key through console.error.
          expect(player.configure({ notAKey: 1 })).toBe(false);
          expect(player.configure("streaming.notAKey", 1)).toBe(false);
          // No media element is attached, so this fails; it must fail quietly.
          await expect(
            player.load("https://a.example/stream.m3u8"),
          ).rejects.toBeDefined();
          await player.destroy();
          expect(typeof g.addEventListener).toBe("function");
        },
      );
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it("keeps one of each cue, without comparing every cue with every other", async () => {
    const added: { startTime: number; endTime: number; text: string }[] = [];
    class FakeCue {
      id = "";
      constructor(
        readonly startTime: number,
        readonly endTime: number,
        readonly text: string,
      ) {}
    }
    const track = {
      label: "en",
      kind: "subtitles",
      mode: "showing",
      cues: [] as unknown[],
      addCue: (cue: FakeCue) => added.push(cue),
    };
    await withGlobals({ VTTCue: FakeCue }, (m) => {
      m.installShakaGlobals();
      const g = globalThis as unknown as Record<string, unknown>;
      g.VTTCue = FakeCue;
      const shaka = jest.requireActual<CueLike>(bundlePath);
      const displayer = new shaka.text.SimpleTextDisplayer(
        { textTracks: [track] },
        "en",
      );
      const cue = (at: number, payload: string, line?: number): object => {
        const made = new shaka.text.Cue(at, at + 1, payload);
        if (line !== undefined) made.line = line;
        return made;
      };
      // Counted on many different cues: comparing every pair would read `payload` tens of thousands of times.
      let reads = 0;
      displayer.append(
        Array.from({ length: 200 }, (_, at) => {
          const made = cue(at, "x");
          Object.defineProperty(made, "payload", {
            enumerable: true,
            get: () => {
              reads++;
              return `line ${at}`;
            },
          });
          return made;
        }),
      );
      expect(reads).toBeLessThan(2000);
      added.length = 0;
      // The repeat of "a" is dropped; the same words at another time or place are not.
      displayer.append([
        cue(1, "a"),
        cue(1, "a"),
        cue(2, "a"),
        cue(1, "a", 3),
        cue(1, "b"),
      ]);
    });
    expect(added.map((c) => `${c.startTime} ${c.text}`).sort()).toEqual([
      "1 a",
      "1 a",
      "1 b",
      "2 a",
    ]);
  });
});

type Globals = typeof import("./shakaGlobals");

/** Every global `installShakaGlobals` may set; each test restores all of them, whatever it overrode. */
const INSTALLED = [
  "document",
  "MediaSource",
  "VTTCue",
  "HTMLMediaElement",
  "navigator",
  "addEventListener",
  "removeEventListener",
  "crypto",
  "TextDecoder",
  "atob",
];

/** A fresh copy of shakaGlobals (its install-once flag reset), with the given globals swapped in meanwhile. */
async function withGlobals(
  overrides: Record<string, unknown>,
  run: (m: Globals) => void | Promise<void>,
): Promise<void> {
  const g = globalThis as unknown as Record<string, unknown>;
  // A fresh, React Native shaped navigator unless the test brings one: the host's (Node's) is shared between test
  // files and has read-only getters.
  const all: Record<string, unknown> = {
    navigator: { product: "ReactNative" },
    ...overrides,
  };
  const names = [...new Set([...INSTALLED, ...Object.keys(all)])];
  const saved = names.map(
    (name) => [name, Object.getOwnPropertyDescriptor(g, name)] as const,
  );
  for (const [name, value] of Object.entries(all)) {
    Object.defineProperty(g, name, {
      value,
      configurable: true,
      writable: true,
    });
  }
  try {
    await jest.isolateModulesAsync(async () => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      await run(require("./shakaGlobals") as Globals);
    });
  } finally {
    for (const [name, descriptor] of saved) {
      if (descriptor !== undefined) Object.defineProperty(g, name, descriptor);
      else delete g[name];
    }
  }
}

/**
 * Runs `install` and answers the names of `target`'s own properties that it added, removed or changed, sorted.
 * Names present before or after both count, so a deleted one shows too.
 */
function changedBy(
  target: Record<string, unknown>,
  install: () => void,
): string[] {
  const names = (): string[] => Object.getOwnPropertyNames(target);
  const before = new Map(names().map((k) => [k, target[k]] as const));
  const had = new Set(names());
  install();
  const all = new Set([...had, ...names()]);
  return [...all]
    .filter(
      (k) =>
        had.has(k) !== Object.prototype.hasOwnProperty.call(target, k) ||
        !Object.is(before.get(k), target[k]),
    )
    .sort();
}

const NAV_FIELDS = [
  "mediaCapabilities",
  "requestMediaKeySystemAccess",
  "userAgent",
];

describe("installShakaGlobals", () => {
  const g = globalThis as unknown as Record<string, unknown>;

  it("installs the names Shaka reads, once", async () => {
    await withGlobals({ document: undefined }, (m) => {
      m.installShakaGlobals();
      const w = g.window as Record<string, unknown>;
      expect((w.MediaSource as { name: string }).name).toBe("MediaSource");
      expect((g.MediaSource as { name: string }).name).toBe("MediaSource");
      expect((w.VTTCue as { name: string }).name).toBe("VTTCue");
      expect(typeof g.atob).toBe("function");
      const nav = g.navigator as Record<string, unknown>;
      expect(typeof nav.requestMediaKeySystemAccess).toBe("function");
      expect(
        typeof (nav.mediaCapabilities as { decodingInfo: unknown })
          .decodingInfo,
      ).toBe("function");
      const doc = g.document;
      m.installShakaGlobals();
      expect(g.document).toBe(doc);
    });
  });

  it("changes no global but the ones it names", async () => {
    const keep = {
      document: undefined,
      TextDecoder: class AppDecoder {},
      crypto: { getRandomValues: () => undefined },
      atob: () => "",
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      // React Native's navigator is a plain object (Node's, under Jest, has read-only getters).
      navigator: { product: "ReactNative" },
    };
    await withGlobals(keep, (m) => {
      const nav = g.navigator as Record<string, unknown>;
      let navChanged: string[] = [];
      const changed = changedBy(g, () => {
        navChanged = changedBy(nav, () => m.installShakaGlobals());
      });
      expect(changed).toEqual([
        "HTMLMediaElement",
        "MediaSource",
        "VTTCue",
        "document",
      ]);
      expect(navChanged).toEqual(NAV_FIELDS);
    });
  });

  it("hands Shaka the player only as a video element", async () => {
    await withGlobals({ document: undefined }, (m) => {
      m.installShakaGlobals();
      const doc = g.document as {
        createElement(tag: string): unknown;
        getElementsByTagName(tag: string): unknown[];
      };
      expect(doc.getElementsByTagName("video")).toEqual([]);
      const player = { fake: "player" };
      m.setShakaMediaElement(player);
      expect(doc.createElement("video")).toBe(player);
      expect(doc.createElement("VIDEO")).toBe(player);
      expect(doc.getElementsByTagName("video")).toEqual([player]);
      expect(doc.getElementsByTagName("track")).toEqual([]);
      for (const tag of ["track", "source", "div", "span"]) {
        const made = doc.createElement(tag) as Record<string, unknown>;
        expect(made).not.toBe(player);
        made.src = "https://a.example/subtitles.vtt";
        expect(player).toEqual({ fake: "player" });
        // Each is its own object.
        expect(doc.createElement(tag)).not.toBe(made);
      }
      // An old tune's release does not clear a newer tune's player.
      m.releaseShakaMediaElement({ fake: "old player" });
      expect(doc.createElement("video")).toBe(player);
      m.releaseShakaMediaElement(player);
      expect(doc.createElement("video")).toBeNull();
      expect(doc.getElementsByTagName("video")).toEqual([]);
    });
  });

  it("keeps the app's crypto and TextDecoder, adding only what Shaka needs", async () => {
    const getRandomValues = jest.fn();
    const appCrypto: Record<string, unknown> = { getRandomValues };
    class AppDecoder {}
    await withGlobals({ crypto: appCrypto, TextDecoder: AppDecoder }, (m) => {
      m.installShakaGlobals();
      expect(g.crypto).toBe(appCrypto);
      expect(appCrypto.getRandomValues).toBe(getRandomValues);
      expect(appCrypto.subtle).toEqual({ name: "platformSubtle" });
      expect((appCrypto.randomUUID as () => string)()).toBe("uuid");
      expect(g.TextDecoder).toBe(AppDecoder);
    });
  });

  it("does not replace an existing crypto.subtle or crypto.randomUUID", async () => {
    const subtle = { name: "appSubtle" };
    const randomUUID = (): string => "app";
    const appCrypto: Record<string, unknown> = { subtle, randomUUID };
    await withGlobals({ crypto: appCrypto }, (m) => {
      m.installShakaGlobals();
      expect(appCrypto.subtle).toBe(subtle);
      expect(appCrypto.randomUUID).toBe(randomUUID);
    });
  });

  it("fills crypto, TextDecoder, atob and the window listeners only when there are none", async () => {
    await withGlobals(
      {
        crypto: undefined,
        TextDecoder: undefined,
        atob: undefined,
        addEventListener: undefined,
        removeEventListener: undefined,
      },
      (m) => {
        const nav = g.navigator as Record<string, unknown>;
        let navChanged: string[] = [];
        const changed = changedBy(g, () => {
          navChanged = changedBy(nav, () => m.installShakaGlobals());
        });
        expect(navChanged).toEqual(NAV_FIELDS);
        expect(changed).toEqual([
          "HTMLMediaElement",
          "MediaSource",
          "TextDecoder",
          "VTTCue",
          "addEventListener",
          "atob",
          "crypto",
          "document",
          "removeEventListener",
        ]);
        const c = g.crypto as Record<string, unknown>;
        expect(Object.keys(c).sort()).toEqual(["randomUUID", "subtle"]);
        expect(c.getRandomValues).toBeUndefined();
        expect(c.subtle).toEqual({ name: "platformSubtle" });
        expect((c.randomUUID as () => string)()).toBe("uuid");
        expect((g.TextDecoder as { name: string }).name).toBe("TextDecoder");
        expect((g.atob as (s: string) => string)("aGk=")).toBe("hi");
        expect(typeof g.addEventListener).toBe("function");
        expect(typeof g.removeEventListener).toBe("function");
      },
    );
  });

  it("installs again in full after an install that threw partway", async () => {
    const refusing = Object.defineProperty({}, "requestMediaKeySystemAccess", {
      set: () => {
        throw new Error("refused");
      },
    });
    await withGlobals({ navigator: refusing }, (m) => {
      expect(() => m.installShakaGlobals()).toThrow();
      const nav: Record<string, unknown> = { product: "ReactNative" };
      g.navigator = nav;
      m.installShakaGlobals();
      expect(nav.userAgent).toBe("AFTCA001");
      expect(typeof nav.requestMediaKeySystemAccess).toBe("function");
    });
  });
});

export {};
