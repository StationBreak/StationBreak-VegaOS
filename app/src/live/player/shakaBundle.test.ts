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
    WebCrypto: { subtle: { name: "platformSubtle" }, randomUUID: () => "uuid" },
    decodingInfo: () => undefined,
    requestMediaKeySystemAccess: () => undefined,
  };
});

const vendor = path.join(__dirname, "..", "..", "vendor", "shaka");
const bundlePath = path.join(vendor, "shaka-player.hls.js");

interface ShakaLike {
  readonly Player: new () => {
    configure(config: object | string, value?: unknown): boolean;
    load(uri: string): Promise<unknown>;
    destroy(): Promise<unknown>;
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
    const saved = {
      add: g.addEventListener,
      remove: g.removeEventListener,
    };
    g.addEventListener = () => undefined;
    g.removeEventListener = () => undefined;
    try {
      const shaka = jest.requireActual<ShakaLike>(bundlePath);
      const player = new shaka.Player();
      // The unpatched build reports an unknown key through console.error.
      expect(player.configure({ notAKey: 1 })).toBe(false);
      expect(player.configure("streaming.notAKey", 1)).toBe(false);
      // No media element is attached, so this fails; it must fail quietly.
      await expect(
        player.load("https://a.example/stream.m3u8"),
      ).rejects.toBeDefined();
      await player.destroy();
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    } finally {
      g.addEventListener = saved.add;
      g.removeEventListener = saved.remove;
      for (const spy of spies) spy.mockRestore();
    }
  });
});

type Globals = typeof import("./shakaGlobals");

/** A fresh copy of shakaGlobals (its install-once flag reset), with the given globals swapped in meanwhile. */
function withGlobals(
  overrides: Record<string, unknown>,
  run: (m: Globals) => void,
): void {
  const g = globalThis as unknown as Record<string, unknown>;
  const saved = Object.keys(overrides).map(
    (name) => [name, Object.getOwnPropertyDescriptor(g, name)] as const,
  );
  for (const [name, value] of Object.entries(overrides)) {
    Object.defineProperty(g, name, {
      value,
      configurable: true,
      writable: true,
    });
  }
  try {
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      run(require("./shakaGlobals") as Globals);
    });
  } finally {
    for (const [name, descriptor] of saved) {
      if (descriptor !== undefined) Object.defineProperty(g, name, descriptor);
      else delete g[name];
    }
  }
}

describe("installShakaGlobals", () => {
  const g = globalThis as unknown as Record<string, unknown>;

  it("installs the names Shaka reads, once", () => {
    withGlobals({ document: undefined }, (m) => {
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

  it("changes no global but the ones it names", () => {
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
    withGlobals(keep, (m) => {
      const before = new Map(
        Object.getOwnPropertyNames(g).map((k) => [k, g[k]] as const),
      );
      const nav = g.navigator as Record<string, unknown>;
      const navBefore = new Map(Object.entries(nav));
      m.installShakaGlobals();
      const changed = Object.getOwnPropertyNames(g)
        .filter((k) => !Object.is(before.get(k), g[k]))
        .sort();
      expect(changed).toEqual([
        "HTMLMediaElement",
        "MediaSource",
        "VTTCue",
        "document",
      ]);
      const navChanged = Object.keys(nav)
        .filter((k) => !Object.is(navBefore.get(k), nav[k]))
        .sort();
      expect(navChanged).toEqual([
        "mediaCapabilities",
        "requestMediaKeySystemAccess",
        "userAgent",
      ]);
    });
  });

  it("hands Shaka the player only as a video element", () => {
    withGlobals({ document: undefined }, (m) => {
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
      m.setShakaMediaElement(null);
      expect(doc.createElement("video")).toBeNull();
      expect(doc.getElementsByTagName("video")).toEqual([]);
    });
  });

  it("keeps the app's crypto and TextDecoder, adding only what Shaka needs", () => {
    const getRandomValues = jest.fn();
    const appCrypto: Record<string, unknown> = { getRandomValues };
    class AppDecoder {}
    withGlobals({ crypto: appCrypto, TextDecoder: AppDecoder }, (m) => {
      m.installShakaGlobals();
      expect(g.crypto).toBe(appCrypto);
      expect(appCrypto.getRandomValues).toBe(getRandomValues);
      expect(appCrypto.subtle).toEqual({ name: "platformSubtle" });
      expect(typeof appCrypto.randomUUID).toBe("function");
      expect(g.TextDecoder).toBe(AppDecoder);
    });
  });

  it("does not replace an existing crypto.subtle or crypto.randomUUID", () => {
    const subtle = { name: "appSubtle" };
    const randomUUID = (): string => "app";
    const appCrypto: Record<string, unknown> = { subtle, randomUUID };
    withGlobals({ crypto: appCrypto }, (m) => {
      m.installShakaGlobals();
      expect(appCrypto.subtle).toBe(subtle);
      expect(appCrypto.randomUUID).toBe(randomUUID);
    });
  });

  it("fills crypto and TextDecoder only when there are none", () => {
    withGlobals({ crypto: undefined, TextDecoder: undefined }, (m) => {
      m.installShakaGlobals();
      const c = g.crypto as Record<string, unknown>;
      expect(c.subtle).toEqual({ name: "platformSubtle" });
      expect(c.getRandomValues).toBeUndefined();
      expect((g.TextDecoder as { name: string }).name).toBe("TextDecoder");
    });
  });
});

export {};
