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
    MediaError: { name: "MediaError" },
    MediaSource: { name: "MediaSource" },
    TextDecoder: { name: "TextDecoder" },
    TextTrackImpl: { name: "TextTrackImpl" },
    VTTCue: { name: "VTTCue" },
    WebCrypto: { name: "WebCrypto" },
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

describe("installShakaGlobals", () => {
  it("installs the names Shaka reads, without a console, and once", () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const globals =
      require("./shakaGlobals") as typeof import("./shakaGlobals");
    const g = globalThis as unknown as Record<string, unknown>;
    const w = g.window as Record<string, unknown>;
    const consoleBefore = w.console;

    globals.installShakaGlobals();

    expect((w.MediaSource as { name: string }).name).toBe("MediaSource");
    expect((g.MediaSource as { name: string }).name).toBe("MediaSource");
    expect((w.VTTCue as { name: string }).name).toBe("VTTCue");
    expect((w.TextDecoder as { name: string }).name).toBe("TextDecoder");
    expect((w.crypto as { name: string }).name).toBe("WebCrypto");
    expect(typeof g.atob).toBe("function");
    const nav = g.navigator as Record<string, unknown>;
    expect(typeof nav.requestMediaKeySystemAccess).toBe("function");
    expect(
      typeof (nav.mediaCapabilities as { decodingInfo: unknown }).decodingInfo,
    ).toBe("function");
    expect(w.console).toBe(consoleBefore);

    const doc = g.document as { createElement(tag: string): unknown };
    const player = { fake: "player" };
    globals.setShakaMediaElement(player);
    expect(doc.createElement("video")).toBe(player);
    expect(g.gmedia).toBe(player);
    globals.setShakaMediaElement(null);
    expect(doc.createElement("video")).toBeNull();

    // A second install changes nothing.
    const docBefore = g.document;
    globals.installShakaGlobals();
    expect(g.document).toBe(docBefore);
  });
});

export {};
