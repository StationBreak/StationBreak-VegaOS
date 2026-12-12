// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// MUST 6 of docs/design/kids-lock-pin-storage.md (the Kids Mode lock must deny at every playback entry point) lists the places a channel
// can start playing from outside the app's own screens: a deep link or the content launcher, Vega Live TV / the EPG / a channel provider,
// a headless JS runtime, a voice or Matter launch, and the recents / search / "continue watching" rows. Each one that does not exist is
// RECORDED AS ABSENT here, so that a future one fails this test until it gets its own lock check (and its own line in the design note).
// The app's own entry points (the guide, the flip keys, the last-channel key, digit entry, the media-control keys) are tested where they
// live (live/LiveScreen.test.tsx, "Kids Mode"). When one of these is added, change the pin below in the same PR as its check.
//
// THIS IS A TRIPWIRE, NOT A PROOF. It reads the manifest as parsed TOML and the source as text. It does not catch a string built at run
// time, a `require(variable)`, or a native module the OS routes to the app. It scans every file Metro bundles: the app AND the two
// packages it consumes from source (metro.config.js: watchFolders and extraNodeModules for ../packages/core and ../packages/jellyfin).
// The raw text is scanned (comments included): a word in a comment is a false positive to be fixed by rewording the comment.
//
// ACCEPTED GAPS (so nobody reads more into it than it is):
//  - app/src/vendor/shaka (the vendored player) and the @stationbreak/keystore package (installed from the checked-in binary tarball
//    app/vendor/stationbreak-keystore.tgz and bundled from node_modules) are bundled but NOT scanned. The keystore dependency spec is
//    pinned below, and the tarball is held to its checked-in sums by keystore/nativePackaging.test.ts (the .sha256 file there lists the
//    files INSIDE the tarball, so that is where it is verified).
//  - Packages in node_modules that are not @amazon-devices ones are covered only by the dependency-value pin (a name, an npm: alias, a
//    file: or git spec for a package that is not on the reviewed list is NOT looked inside).
//  - An entry point reached through a REVIEWED platform package (an export of @amazon-devices/react-native-kepler, say) is caught only
//    if its identifier is on the lists below.

export {};
declare const __dirname: string;
interface Dirent {
  name: string;
  isDirectory(): boolean;
}
const fs = jest.requireActual<{
  readdirSync(dir: string, o: { withFileTypes: true }): Dirent[];
  readFileSync(file: string, encoding: "utf8"): string;
  existsSync(file: string): boolean;
}>("fs");
const path = jest.requireActual<{
  join(...parts: string[]): string;
  relative(from: string, to: string): string;
}>("path");
const toml = jest.requireActual<{
  parse(text: string): Record<string, unknown>;
}>("toml");

const repo = path.join(__dirname, "..", "..");
const appRoot = path.join(repo, "app");
const readText = (file: string): string =>
  fs.readFileSync(path.join(repo, file), "utf8");
const readJson = (file: string): Record<string, unknown> =>
  JSON.parse(readText(file)) as Record<string, unknown>;

// Source Metro can bundle: JS and TS in the app, and in the packages the app reads from source. Tests are skipped (by name only);
// the vendored player and node_modules are not ours.
const SOURCE = /\.[cm]?[jt]sx?$/;
const TEST = /\.test\.[tj]sx?$/;
function walk(dir: string, skip: (rel: string) => boolean): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    const rel = path.relative(repo, file);
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules" && !skip(rel))
        out.push(...walk(file, skip));
    } else if (SOURCE.test(entry.name) && !TEST.test(entry.name)) {
      out.push(rel);
    }
  }
  return out;
}
const rootFiles = fs
  .readdirSync(appRoot, { withFileTypes: true })
  .filter((e) => !e.isDirectory() && SOURCE.test(e.name) && !TEST.test(e.name))
  .map((e) => `app/${e.name}`);
const scanned = [
  ...rootFiles,
  ...walk(path.join(appRoot, "src"), (rel) => rel === "app/src/vendor/shaka"),
  ...walk(path.join(repo, "packages", "core", "src"), () => false),
  ...walk(path.join(repo, "packages", "jellyfin", "src"), () => false),
]
  .sort()
  .map((file) => ({ file, text: readText(file) }));
const using = (pattern: RegExp): string[] =>
  scanned.filter((f) => pattern.test(f.text)).map((f) => f.file);

describe("the scan covers what Metro bundles (non-vacuity)", () => {
  it("reads the app's entry, its sources and both packages, and finds known files in each", () => {
    expect(scanned.length).toBeGreaterThan(300);
    const files = scanned.map((f) => f.file);
    for (const known of [
      "app/index.js",
      "app/metro.config.js",
      "app/src/App.tsx",
      "app/src/live/player/liveMediaControls.ts",
      "packages/core/src/index.ts",
      "packages/jellyfin/src/index.ts",
    ]) {
      expect(files).toContain(known);
    }
    expect(
      files.filter((f) => f.startsWith("packages/core/src/")).length,
    ).toBeGreaterThan(50);
    expect(
      files.filter((f) => f.startsWith("packages/jellyfin/src/")).length,
    ).toBeGreaterThan(5);
    expect(files.some((f) => f.startsWith("app/src/vendor/shaka"))).toBe(false);
    expect(files.some((f) => TEST.test(f))).toBe(false);
  });

  it("the bundler config still pulls in exactly those two packages (so no third source tree is bundled unscanned)", () => {
    const metro = readText("app/metro.config.js");
    expect(metro).toContain("watchFolders: [core, jellyfin]");
    expect(metro).toContain('"@stationbreak/core": core');
    expect(metro).toContain('"@stationbreak/jellyfin": jellyfin');
    expect(metro).toContain('path.resolve(__dirname, "../packages/core")');
    expect(metro).toContain('path.resolve(__dirname, "../packages/jellyfin")');
  });

  it("the app's entry is index.js, registered as the main component named in app.json", () => {
    expect(fs.existsSync(path.join(appRoot, "index.js"))).toBe(true);
    expect("main" in readJson("app/package.json")).toBe(false);
    expect(readJson("app/app.json").name).toBe("tv.stationbreak.app.main");
  });
});

describe("MUST 6: the entry points that do not exist, recorded as absent", () => {
  const manifest = toml.parse(readText("app/manifest.toml")) as Record<
    string,
    unknown
  > & {
    wants: Record<string, unknown>;
  };

  it("the manifest declares exactly one component, the interactive main one, and offers only the gipc uuid service", () => {
    expect(Object.keys(manifest).sort()).toEqual([
      "components",
      "extras",
      "needs",
      "offers",
      "os",
      "package",
      "schema-version",
      "wants",
    ]);
    expect(manifest.components).toEqual({
      interactive: [
        {
          id: "tv.stationbreak.app.main",
          "runtime-module":
            "/com.amazon.kepler.runtime.react_native_kepler_4@IReactNativeKepler_0",
          "launch-type": "singleton",
          categories: [
            "com.amazon.category.main",
            "com.amazon.category.kepler.media",
          ],
        },
      ],
    });
    expect(manifest.offers).toEqual({
      service: [{ id: "com.amazon.gipc.uuid.*" }],
    });
    expect(manifest.needs).toEqual({});
    // What the app asks of the OS: modules, services and one privilege; never a provider or a launcher.
    expect(Object.keys(manifest.wants).sort()).toEqual([
      "module",
      "privilege",
      "service",
    ]);
    expect((manifest as { provides?: unknown }).provides).toBeUndefined();
  });

  it("the only interface the app provides is the media-playback server (skip and speed), through one interface.provider extra", () => {
    expect(manifest.extras).toEqual([
      {
        key: "interface.provider",
        "component-id": "tv.stationbreak.app.main",
        value: {
          application: {
            interface: [
              {
                interface_name: "com.amazon.kepler.media.IMediaPlaybackServer",
                command_options: ["SkipForward", "SkipBackward"],
                features: ["VariableSpeed"],
              },
            ],
          },
        },
      },
    ]);
  });

  it("no package (the app's or either source package's) depends on a platform package outside the reviewed list, by name OR by value (an npm: alias)", () => {
    const reviewed = [
      "@amazon-devices/eslint-plugin-kepler",
      // Fonts (layout/FontsGate.tsx): useFonts needs these three and `expo`, per the Vega expo-font page.
      "@amazon-devices/expo-asset",
      "@amazon-devices/expo-constants",
      "@amazon-devices/expo-font",
      "@amazon-devices/kepler-cli-platform",
      "@amazon-devices/kepler-file-system",
      "@amazon-devices/kepler-media-controls",
      "@amazon-devices/kepler-media-types",
      "@amazon-devices/kepler-performance-api",
      "@amazon-devices/keplercrypto",
      "@amazon-devices/keplerscript-turbomodule-api",
      "@amazon-devices/react-native-kepler",
      // Stan's drawing (#467): a system-deployed library, no permission or service of its own.
      "@amazon-devices/react-native-svg",
      "@amazon-devices/react-native-w3cmedia",
    ];
    // The async-storage package reaches the app as an alias to an Amazon build, as a dependency and as an override.
    const aliased = ["@react-native-async-storage/async-storage"];
    const found: string[] = [];
    const visit = (where: string, table: unknown): void => {
      if (typeof table !== "object" || table === null) return;
      for (const [key, value] of Object.entries(
        table as Record<string, unknown>,
      )) {
        if (typeof value === "string") {
          if (
            key.startsWith("@amazon-devices/") ||
            value.includes("@amazon-devices/")
          )
            found.push(`${where} ${key}`);
        } else {
          visit(`${where} ${key}`, value);
        }
      }
    };
    for (const file of [
      "app/package.json",
      "packages/core/package.json",
      "packages/jellyfin/package.json",
    ]) {
      const pkg = readJson(file);
      for (const field of [
        "dependencies",
        "devDependencies",
        "peerDependencies",
        "optionalDependencies",
        "overrides",
        "resolutions",
      ]) {
        visit(`${file} ${field}`, pkg[field]);
      }
    }
    const names = found.map((f) => f.split(" ").pop() ?? "");
    for (const name of names) expect([...reviewed, ...aliased]).toContain(name);
    // Every reviewed name is still there (the list is exact, not a ceiling): a removal is a change to review too.
    expect(
      new Set(names.filter((n) => n.startsWith("@amazon-devices/"))),
    ).toEqual(new Set(reviewed));
    expect(
      found.filter((f) => f.includes("async-storage")).length,
    ).toBeGreaterThan(0);
    // The two source packages declare no platform package at all.
    expect(found.filter((f) => f.startsWith("packages/"))).toEqual([]);
  });

  it("deep links and the content launcher: no Linking use, no initial-URL read, no launcher import", () => {
    expect(using(/\bLinking\b|getInitialURL|\buseURL\b|openURL/)).toEqual([]);
    expect(
      using(
        /ContentLauncher|content-launcher|ILauncher|launchContent|handleLaunchContent/i,
      ),
    ).toEqual([]);
  });

  it("Vega Live TV, the EPG and a channel provider: no program-lineup, channel-server or content-personalization import", () => {
    expect(
      using(
        /IProgramLineupProvider|ProgramLineup|kepler[-_]channel|ChannelServer|ChannelProvider|ContentPersonalization|SubscriptionEntitlement/,
      ),
    ).toEqual([]);
  });

  it("the keystore package is the one reviewed tarball, held to its sums by the packaging test", () => {
    const deps = readJson("app/package.json").dependencies as Record<
      string,
      string
    >;
    expect(deps["@stationbreak/keystore"]).toBe(
      "file:vendor/stationbreak-keystore.tgz",
    );
    expect(
      fs.existsSync(path.join(appRoot, "vendor", "stationbreak-keystore.tgz")),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(appRoot, "vendor", "stationbreak-keystore.sha256"),
      ),
    ).toBe(true);
    expect(readText("app/src/keystore/nativePackaging.test.ts")).toContain(
      "vendor.vendorSums(TARBALL)",
    );
  });

  it("a headless JS runtime: the one registration is the main component; no headless task or runnable is registered", () => {
    expect(
      using(
        /registerHeadlessTask|registerRunnable|HeadlessJsTask|headlessTask|registerCancellableHeadlessTask/,
      ),
    ).toEqual([]);
    // Any spelling of a registration (a call, a line break before the dot, bracket access, a destructured binding): the bare name.
    const register =
      /\bregister(Component|Runnable|HeadlessTask|CancellableHeadlessTask)\b/g;
    expect(
      using(
        /\bregister(Component|Runnable|HeadlessTask|CancellableHeadlessTask)\b/,
      ),
    ).toEqual(["app/index.js"]);
    expect(readText("app/index.js").match(register)).toEqual([
      "registerComponent",
    ]);
  });

  it("voice and Matter launches: no Matter, casting, voice or Alexa package or cluster handler", () => {
    expect(
      using(/@amazon-devices\/[\w-]*(matter|cast|voice|alexa|speech)/i),
    ).toEqual([]);
    expect(
      using(
        /handleLaunchContent|handleGetSetupPin|MatterCasting|PlatformCluster/,
      ),
    ).toEqual([]);
  });

  it("the one remote/voice route that exists is the Vega media-controls server: its handlers live in liveMediaControls.ts only and forward to the live transport", () => {
    expect(
      using(
        /KeplerMediaControlHandler|handlePlay|handlePause|handleSkipForward|handleSkipBackward/,
      ),
    ).toEqual(["app/src/live/player/liveMediaControls.ts"]);
  });

  it('recents, search and "continue watching" rows: no search, recommendation, watchlist or catalog-integration package', () => {
    expect(
      using(
        /@amazon-devices\/[\w-]*(search|recommend|personaliz|watchlist|catalog|recents|continue)/i,
      ),
    ).toEqual([]);
    expect(
      using(/continueWatching|ContinueWatching|recentlyWatched|watchNext/),
    ).toEqual([]);
  });
});
