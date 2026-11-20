import * as fs from "fs";
import * as path from "path";

// An upgrade gate for what the media package (`@amazon-devices/react-native-w3cmedia`) can print (#149). The app turns
// the package's level down to NONE (release) or ERROR (debug) after every player (platformLogging.ts), which holds only
// while three things about the package stay true: it prints through `LogUtil` (so the level governs it) except for a few
// lines known to carry nothing sensitive; no ERROR line carries a URL, URI or cue text; and one place resets the level.
// The package is pinned to the version audited here, so an upgrade fails this test until its logging has been read again.

const AUDITED_VERSION = "2.3.5";

/** A source file's name and text. */
type Files = Readonly<Record<string, string>>;

/** Lines with a direct `console.` call outside LogUtils.js: they ignore the package's level. */
function directConsoleLines(files: Files): string[] {
  const out: string[] = [];
  for (const [name, text] of Object.entries(files)) {
    if (name.endsWith("LogUtils.js")) continue;
    for (const line of text.split("\n")) {
      if (/\bconsole\./.test(line)) out.push(`${name}: ${line.trim()}`);
    }
  }
  return out;
}

/** What a log statement prints that is not fixed text: its `${...}` parts and the arguments that are not string literals. */
function valuesOf(args: string): string {
  const interpolated = [...args.matchAll(/\$\{([^}]*)\}/g)].map((m) => m[1]);
  const rest = args
    .replace(/`[^`]*`/g, "")
    .replace(/'[^']*'/g, "")
    .replace(/"[^"]*"/g, "");
  return [...interpolated, rest].join(" ");
}

/** The text of every `LogUtil.error(...)` statement that prints a value named like a URL, URI, src or cue. */
function sensitiveErrorLines(files: Files): string[] {
  const out: string[] = [];
  for (const [name, text] of Object.entries(files)) {
    for (const match of text.matchAll(/LogUtil\.error\(([\s\S]*?)\);/g)) {
      if (/\b(uri|url|src)\b|cue/i.test(valuesOf(match[1]))) {
        out.push(`${name}: ${match[1].trim()}`);
      }
    }
  }
  return out;
}

/** The files that call `initializeLogging(`, which resets the level (its own definition is not a call). */
function initializers(files: Files): string[] {
  return Object.entries(files)
    .filter(
      ([name, text]) =>
        !name.endsWith("LogLevelInitializer.js") &&
        /\binitializeLogging\)?\(\)/.test(text),
    )
    .map(([name]) => name);
}

describe("the audit's own checks", () => {
  it("finds a direct console call outside LogUtils.js, and nothing inside it", () => {
    expect(
      directConsoleLines({
        "a/LogUtils.js": "console.log(x)",
        "a/B.js": "ok\n  console.log(`uri ${u}`)",
      }),
    ).toEqual(["a/B.js: console.log(`uri ${u}`)"]);
  });

  it("finds an ERROR statement that prints a URL-like value, even over several lines", () => {
    expect(
      sensitiveErrorLines({
        "a/B.js": "LogUtil.error(`bad`);\nLogUtil.error('x',\n  this.uri);",
      }),
    ).toEqual(["a/B.js: 'x',\n  this.uri"]);
    expect(
      sensitiveErrorLines({ "a/B.js": "LogUtil.error(`bad ${this.src}`);" }),
    ).toEqual(["a/B.js: `bad ${this.src}`"]);
  });

  it("does not flag fixed text that merely contains the words, nor values that are not URL-like", () => {
    expect(
      sensitiveErrorLines({
        "a/B.js":
          "LogUtil.error('addCue failed, only VTTCue is supported');\nLogUtil.error(`codec:${codec} in ${this.sourceBufferId}`);",
      }),
    ).toEqual([]);
  });

  it("finds a call to initializeLogging and not its definition", () => {
    expect(
      initializers({
        "a/LogLevelInitializer.js": "function initializeLogging() {}",
        "a/MediaPlayer.js": "(0, X.initializeLogging)();",
        "a/Other.js": "nothing",
      }),
    ).toEqual(["a/MediaPlayer.js"]);
  });
});

describe("the installed media package", () => {
  const root = path.dirname(
    require.resolve("@amazon-devices/react-native-w3cmedia/package.json"),
  );
  const dist = path.join(root, "dist");

  function readAll(dir: string, into: Record<string, string> = {}): Files {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) readAll(full, into);
      else if (entry.name.endsWith(".js")) {
        into[path.relative(dist, full)] = fs.readFileSync(full, "utf8");
      }
    }
    return into;
  }
  const files = readAll(dist);

  it("is the version whose logging was audited; read its logging again after an upgrade", () => {
    const { version } = JSON.parse(
      fs.readFileSync(path.join(root, "package.json"), "utf8"),
    ) as { version: string };
    expect(version).toBe(AUDITED_VERSION);
  });

  it("prints outside its log level only the two lines known to carry nothing sensitive", () => {
    expect(directConsoleLines(files)).toEqual([
      'MediaPlayer.js: console.log("MediaPlayer: MediaElement is not available, cache the autoplay value for now");',
      "MediaPlayer.js: console.log(`MediaPlayer:pitchMultiplier ${_pitchMultiplier}`);",
    ]);
  });

  it("has no ERROR line that names a URL, URI, src or cue", () => {
    expect(sensitiveErrorLines(files)).toEqual([]);
  });

  it("resets its log level in one place, the player's constructor", () => {
    expect(initializers(files)).toEqual(["MediaPlayer.js"]);
  });
});
