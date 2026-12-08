// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// MUST 6 of docs/design/kids-lock-pin-storage.md (the Kids Mode lock must deny at every playback entry point) lists the places a channel
// can start playing from outside the app's own screens: a deep link or the content launcher, Vega Live TV / the EPG / a channel provider,
// a headless JS runtime, a voice or Matter launch, and the recents / search / "continue watching" rows. Each one that does not exist is
// RECORDED AS ABSENT here, so that a future one fails this test until it gets its own lock check (and its own line in the design note).
// The app's own entry points (the guide, the flip keys, the last-channel key, digit entry, the media-control keys) are tested where they
// live (live/LiveScreen.test.tsx, "Kids Mode"). When one of these is added, change the pin below in the same PR as its check.

export {};
declare const __dirname: string;
interface Dirent {
  name: string;
  isDirectory(): boolean;
}
const fs = jest.requireActual<{
  readdirSync(dir: string, o: { withFileTypes: true }): Dirent[];
  readFileSync(file: string, encoding: "utf8"): string;
}>("fs");
const path = jest.requireActual<{
  join(...parts: string[]): string;
  relative(from: string, to: string): string;
}>("path");

const appRoot = path.join(__dirname, "..");
const read = (file: string): string =>
  fs.readFileSync(path.join(appRoot, file), "utf8");

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules" && entry.name !== "vendor") {
        out.push(...sources(file));
      }
    } else if (
      /\.(ts|tsx|js)$/.test(entry.name) &&
      !/\.test\./.test(entry.name)
    ) {
      out.push(file);
    }
  }
  return out;
}

const code = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const app = [
  ...sources(path.join(appRoot, "src")),
  path.join(appRoot, "index.js"),
].map((file) => ({
  file: path.relative(appRoot, file),
  text: code(fs.readFileSync(file, "utf8")),
}));
const using = (pattern: RegExp): string[] =>
  app.filter((f) => pattern.test(f.text)).map((f) => f.file);

describe("MUST 6: the entry points that do not exist, recorded as absent", () => {
  const manifest = read("manifest.toml").replace(/^\s*#.*$/gm, "");
  const headers = [...manifest.matchAll(/^\s*(\[\[?[^\]\n]+\]\]?)\s*$/gm)].map(
    (m) => m[1] ?? "",
  );

  it("the manifest declares exactly one component, the interactive main one: no service, headless, provider or launcher component", () => {
    expect(headers.filter((h) => h.includes("components"))).toEqual([
      "[components]",
      "[[components.interactive]]",
    ]);
    expect(
      manifest.match(/^id = "tv\.stationbreak\.app\.main"/gm),
    ).toHaveLength(1);
    expect(manifest).toContain('launch-type = "singleton"');
    expect(manifest).toMatch(
      /categories = \["com\.amazon\.category\.main", "com\.amazon\.category\.kepler\.media"\]/,
    );
  });

  it("the manifest offers only the gipc uuid service, and names no provider or launcher interface but the media-playback server", () => {
    expect(headers.filter((h) => h.includes("offers"))).toEqual([
      "[offers]",
      "[[offers.service]]",
    ]);
    const offered = manifest.slice(
      manifest.indexOf("[offers]"),
      manifest.indexOf("[components]"),
    );
    expect([...offered.matchAll(/^id = "([^"]+)"/gm)].map((m) => m[1])).toEqual(
      ["com.amazon.gipc.uuid.*"],
    );
    // The one interface the app provides: the media controls' playback server (skip and speed only, no launch or play-this).
    expect(
      [...manifest.matchAll(/interface_name = "([^"]+)"/g)].map((m) => m[1]),
    ).toEqual(["com.amazon.kepler.media.IMediaPlaybackServer"]);
    expect(manifest).toContain(
      'command_options = ["SkipForward", "SkipBackward"]',
    );
    expect(manifest).not.toMatch(
      /launcher|ProgramLineup|ChannelServer|Matter|casting|voice|search|recommend/i,
    );
  });

  it("the extras name one interface provider only: this app's main component", () => {
    expect(
      [...manifest.matchAll(/^key = "([^"]+)"/gm)].map((m) => m[1]),
    ).toEqual(["interface.provider"]);
    expect(
      headers.filter(
        (h) => h.startsWith("[[extras") || h.startsWith("[extras"),
      ),
    ).toEqual([
      "[[extras]]",
      "[extras.value.application]",
      "[[extras.value.application.interface]]",
    ]);
  });

  it("the Amazon packages the app depends on are pinned: none is a launcher, Live TV, channel, Matter, voice or search package", () => {
    const pkg = JSON.parse(read("package.json")) as {
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    const names = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })
      .filter((n) => n.startsWith("@amazon-devices/"))
      .sort();
    expect(names).toEqual([
      "@amazon-devices/eslint-plugin-kepler",
      "@amazon-devices/kepler-cli-platform",
      "@amazon-devices/kepler-file-system",
      "@amazon-devices/kepler-media-controls",
      "@amazon-devices/kepler-media-types",
      "@amazon-devices/kepler-performance-api",
      "@amazon-devices/keplercrypto",
      "@amazon-devices/keplerscript-turbomodule-api",
      "@amazon-devices/react-native-kepler",
      "@amazon-devices/react-native-w3cmedia",
    ]);
  });

  it("deep links and the content launcher: no Linking use, no initial-URL read, no launcher import", () => {
    expect(
      using(
        /\bLinking\b|getInitialURL|Linking\.addEventListener|openURL|\buseURL\b/,
      ),
    ).toEqual([]);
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

  it("a headless JS runtime: the one registration is the main component; no headless task or runnable is registered", () => {
    expect(
      using(
        /registerHeadlessTask|registerRunnable|HeadlessJsTask|headlessTask|AppRegistry\.registerCancellableHeadlessTask/,
      ),
    ).toEqual([]);
    expect(
      app
        .find((f) => f.file === "index.js")
        ?.text.match(/AppRegistry\.register\w+\(/g),
    ).toEqual(["AppRegistry.registerComponent("]);
    expect(using(/AppRegistry\.register\w+\(/)).toEqual(["index.js"]);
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
    ).toEqual(["src/live/player/liveMediaControls.ts"]);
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
