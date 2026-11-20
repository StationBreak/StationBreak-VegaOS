import * as fs from "fs";
import * as path from "path";

// What the media package (`@amazon-devices/react-native-w3cmedia`) can print, and why the app's level of NONE
// (`quietPlatformLogs`, set after every player) is enough IF it is the logger the player uses (#149). Its logger prints a
// text track's URI at INFO and every rendered cue's text at WARN, so the app must keep it off. That holds while three
// things about the package stay true, each checked below against the installed `dist/*.js`: at NONE the logger prints
// nothing; only two known `console.log` lines bypass the logger (they carry nothing sensitive); and the level is reset
// in one place only. The package is pinned to the version audited here, so an upgrade fails this test until its logging
// has been read again.
//
// OPEN, needs a stick: that `LogUtil` is the instance the player uses. The app's read-back proves only the instance the
// app required. A stick takes `LogUtils`, `LogLevel` and `LogLevelInitializer` from the OS (the package's SystemModules
// list), which an OS update can change on its own, and a second instance would leave the package logging at INFO/WARN
// with the read-back still passing. Until a subtitle has been shown on a stick and the device log checked for `api_key=`,
// URLs and cue text, this is not a guarantee.
//
// Also not covered: the package's Hermes `SystemBundles/`; `keplermediadescriptor` (a dependency of the player), which
// calls `console.debug`/`console.error` with capability queries (mime types, codecs, bitrates; no URL); the level before
// the first player is made (INFO; only constant strings, ids and mime or codec strings print then); and native pipeline
// logs, which are not JavaScript at all.

const AUDITED_VERSION = "2.3.5";

// The one file that defines the logger and so may name `console` freely (its path inside dist/).
const LOGGER_FILE = "LogUtils.js";

/** A source file's name and text. */
type Files = Readonly<Record<string, string>>;

/** Lines with a direct `console.` call outside LogUtils.js: they ignore the package's level. */
function directConsoleLines(files: Files): string[] {
  const out: string[] = [];
  for (const [name, text] of Object.entries(files)) {
    if (name === LOGGER_FILE) continue;
    for (const line of text.split("\n")) {
      if (/\bconsole\./.test(line)) out.push(`${name}: ${line.trim()}`);
    }
  }
  return out;
}

/** Uses of `console` that are not a member access (an alias or a bracket access) outside LogUtils.js. */
function unreadableConsoleUses(files: Files): string[] {
  const out: string[] = [];
  for (const [name, text] of Object.entries(files)) {
    if (name === LOGGER_FILE) continue;
    for (const match of text.matchAll(/\bconsole\b(?!\.)/g)) {
      out.push(`${name}@${match.index}`);
    }
  }
  return out;
}

/** The files that call `setLogLevel(`, which sets the level (its own definition is in the logger file). */
function levelSetters(files: Files): string[] {
  return Object.entries(files)
    .filter(
      ([name, text]) => name !== LOGGER_FILE && /\bsetLogLevel\(/.test(text),
    )
    .map(([name]) => name);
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
  it("finds a direct console call outside LogUtils.js, and nothing inside the logger file itself", () => {
    expect(
      directConsoleLines({
        "LogUtils.js": "console.log(x)",
        "a/LogUtils.js": "console.log(y)",
        "a/B.js": "ok\n  console.log(`uri ${u}`)",
      }),
    ).toEqual([
      "a/LogUtils.js: console.log(y)",
      "a/B.js: console.log(`uri ${u}`)",
    ]);
  });

  it("finds a use of console that is not a member access, and not a plain one", () => {
    expect(
      unreadableConsoleUses({
        "a/B.js":
          "const c = console; c.log(x); console['log'](y); console.log(z);",
      }).length,
    ).toBe(2);
  });

  it("finds a call to setLogLevel outside the logger file", () => {
    expect(
      levelSetters({
        "LogUtils.js": "static setLogLevel(level) {}",
        "a/LogLevelInitializer.js": "LogUtil.setLogLevel(3);",
        "a/Other.js": "nothing",
      }),
    ).toEqual(["a/LogLevelInitializer.js"]);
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

  it("prints nothing through its logger at the level the app leaves (NONE), whatever the call", () => {
    const { LogUtil } = jest.requireActual<{
      readonly LogUtil: Record<string, (...args: unknown[]) => void> & {
        setLogLevel(level: number): void;
      };
    }>("@amazon-devices/react-native-w3cmedia/dist/LogUtils");
    const methods = ["log", "info", "warn", "error", "debug", "trace"] as const;
    const spies = methods.map((m) =>
      jest.spyOn(console, m).mockImplementation(() => undefined),
    );
    try {
      LogUtil.setLogLevel(0);
      for (const call of ["error", "warn", "info", "debug", "verbose"]) {
        LogUtil[call]("synthetic text with a uri https://media.example/x", {
          a: 1,
        });
      }
      LogUtil.printStack("synthetic frame one\nsynthetic frame two");
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it("prints outside its logger only the two lines known to carry nothing sensitive", () => {
    expect(directConsoleLines(files)).toEqual([
      'MediaPlayer.js: console.log("MediaPlayer: MediaElement is not available, cache the autoplay value for now");',
      "MediaPlayer.js: console.log(`MediaPlayer:pitchMultiplier ${_pitchMultiplier}`);",
    ]);
    expect(unreadableConsoleUses(files)).toEqual([]);
  });

  it("resets its log level in one place, the player's constructor, through the initializer alone", () => {
    expect(initializers(files)).toEqual(["MediaPlayer.js"]);
    expect(levelSetters(files)).toEqual(["LogLevelInitializer.js"]);
  });
});
