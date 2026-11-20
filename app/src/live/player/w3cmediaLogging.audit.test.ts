import * as fs from "fs";
import * as path from "path";

// An upgrade gate for what the media package (`@amazon-devices/react-native-w3cmedia`) can print (#149). The app turns
// the package's level down to NONE (release) or ERROR (debug) after every player (platformLogging.ts), which holds only
// while three things about the package stay true: it prints through `LogUtil` (so the level governs it) except for a few
// lines known to carry nothing sensitive; every VALUE an ERROR line prints, in each file, has been read and judged to
// carry no URL, URI or cue text; and one place resets the level. The package is pinned to the version audited here, so an
// upgrade fails this test until its logging has been read again.
//
// Deliberately NOT audited: the WARN, INFO, DEBUG and VERBOSE calls (`LogUtil.warn/info/debug/verbose/printStack`). At
// the level the app leaves (ERROR or lower) they print nothing, so they depend entirely on the runtime check in
// `quietPlatformLogs` (the level is read back after it is set). They do carry URIs and cue text (TextTrackImpl,
// TimeMarchesOnAlgo, MediaElementEventRouter).
//
// What this covers is the package's `dist/*.js` as installed under node_modules. It does not read `SystemBundles/` (the
// package's Hermes bundles) and on a stick the player's `LogUtils`, `LogLevel` and `LogLevelInitializer` come from the OS
// (the package's SystemModules list), which an OS update can change on its own. The device check (VENDOR.md) must still
// confirm that no `api_key=`, URL or cue text reaches the device log.

const AUDITED_VERSION = "2.3.5";

/**
 * Every value an ERROR line prints in 2.3.5, as "file: value", each read and judged to carry no URL, URI or cue text. By
 * file, so that a name judged safe in one place is not taken as safe in another.
 */
const REVIEWED_ERROR_VALUES: readonly string[] = [
  // Fixed tags, numbers, ids and error codes.
  "EncryptedMediaImpl.js: DEBUG_TAG", // a constant tag string
  "EncryptedMediaImpl.js: onCloseCallback.result.error_code", // a numeric code
  "EncryptedMediaImpl.js: onCloseCallback.result.mpb_error", // a numeric code
  "MediaPlayer.js: _pitchMultiplier", // a number
  "SourceBufferImpl.js: ret", // an append result code
  "SourceBufferImpl.js: this.sourceBufferId", // a numeric id
  "mimeparser/CodecProfileLevelParser.js: fields.length", // a number
  // Mime types, codecs and capability configuration values: container and codec names, never a location.
  "SourceBufferImpl.js: mimeType",
  "SourceBufferImpl.js: this.mimeType.type",
  "W3CMediaCapabilitiesImpl.js: configuration.audio.contentType",
  "W3CMediaCapabilitiesImpl.js: configuration.video.colorGamut",
  "W3CMediaCapabilitiesImpl.js: configuration.video.contentType",
  "W3CMediaCapabilitiesImpl.js: configuration.video.hdrMetadataType",
  "W3CMediaCapabilitiesImpl.js: configuration.video.transferFunction",
  "constants/MimeTypeRegistry.js: codec",
  "constants/MimeTypeRegistry.js: mimeType",
  "constants/MimeTypeRegistry.js: mimeType.essence",
  "interface/MediaSource.js: mimeType.type",
  "interface/MediaSource.js: type",
  // Error objects: from the capability check's catch (W3CMediaCapabilitiesImpl, around an async call, so close to dead) and
  // from the native player-session calls (PlayerSessionClient: setPlaybackState, destroy). Read for 2.3.5 and judged not
  // to carry the playback URL; the native exception text cannot be seen from JavaScript, so the device check looks here
  // first.
  "W3CMediaCapabilitiesImpl.js: error",
  "playersessionclient/PlayerSessionClient.js: error",
];

/** A source file's name and text. */
type Files = Readonly<Record<string, string>>;

// One pass over the quoted parts: a string literal in any of the three quote styles (a quote inside another kind of
// quote is part of it), so stripping one kind cannot cut into another.
const LITERAL = /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g;

// The one file that defines the logger and so may name `console` and `LogUtil` freely (its path inside dist/).
const LOGGER_FILE = "LogUtils.js";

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

/** The comma-separated parts of `text` that are not inside brackets, trimmed and without empties. */
function topLevelParts(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth--;
    else if (c === "," && depth === 0) {
      parts.push(text.slice(from, i));
      from = i + 1;
    }
  }
  parts.push(text.slice(from));
  return parts.map((p) => p.trim()).filter((p) => p !== "");
}

/** What a log statement's arguments print that is not fixed text: the `${...}` parts of template literals and every argument that is not a literal. */
function printedValues(args: string): string[] {
  const values: string[] = [];
  for (const literal of args.match(LITERAL) ?? []) {
    if (!literal.startsWith("`")) continue;
    for (const part of literal.matchAll(/\$\{([^}]*)\}/g)) {
      values.push(part[1].trim());
    }
  }
  return [...values, ...topLevelParts(args.replace(LITERAL, ""))];
}

/**
 * The distinct "file: value" pairs the `LogUtil.error(...)` statements print, sorted. A comment inside a statement is
 * reported as a value of its own: a quote in a comment can confuse the literal reading, so it must be looked at.
 */
function errorValues(files: Files): string[] {
  const seen = new Set<string>();
  for (const [name, text] of Object.entries(files)) {
    for (const match of text.matchAll(/LogUtil\.error\(([\s\S]*?)\);/g)) {
      if (/\/\/|\/\*/.test(match[1]))
        seen.add(`${name}: <comment in the statement>`);
      for (const value of printedValues(match[1]))
        seen.add(`${name}: ${value}`);
    }
  }
  return [...seen].sort();
}

// The only ways `LogUtil` is used: a call of one of these. ERROR is audited above; the rest print nothing at ERROR or lower.
const LOG_METHODS =
  "error|warn|info|debug|verbose|printStack|setLogLevel|getLogLevel|getCurrentLogLevelName";

/** Uses of `LogUtil` that are not a call of a known method (an alias, `.call`, a bracket access), which the audit cannot read. */
function unreadableLogUtilUses(files: Files): string[] {
  const out: string[] = [];
  const unknown = new RegExp(`\\bLogUtil\\b(?!\\.(?:${LOG_METHODS})\\()`, "g");
  for (const [name, text] of Object.entries(files)) {
    if (name === LOGGER_FILE) continue;
    for (const match of text.matchAll(unknown))
      out.push(`${name}@${match.index}`);
  }
  return out;
}

/** Uses of `console` that are not a member access (an alias or a bracket access) outside LogUtils.js. */
function unreadableConsoleUses(files: Files): string[] {
  const out: string[] = [];
  for (const [name, text] of Object.entries(files)) {
    if (name === LOGGER_FILE) continue;
    for (const match of text.matchAll(/\bconsole\b(?!\.)/g))
      out.push(`${name}@${match.index}`);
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

  it("reads the values a statement prints, by file: interpolations and non-literal arguments, over several lines", () => {
    expect(
      errorValues({
        "a/B.js":
          "LogUtil.error(`bad ${this.src_} in ${mediaUrl}`);\nLogUtil.error('x',\n  this.uri, fn(a, b));",
      }),
    ).toEqual([
      "a/B.js: fn(a, b)",
      "a/B.js: mediaUrl",
      "a/B.js: this.src_",
      "a/B.js: this.uri",
    ]);
  });

  it("keeps the same name in two files apart", () => {
    expect(
      errorValues({
        "a/B.js": "LogUtil.error('x', type);",
        "a/C.js": "LogUtil.error('x', type);",
      }),
    ).toEqual(["a/B.js: type", "a/C.js: type"]);
  });

  it("does not let an apostrophe inside a double-quoted message hide a value", () => {
    expect(
      errorValues({ "a/B.js": `LogUtil.error("can't", this.uri, 'x');` }),
    ).toEqual(["a/B.js: this.uri"]);
  });

  it("does not let an apostrophe in a comment hide a value: a comment in a statement is itself reported", () => {
    expect(
      errorValues({
        "a/B.js": "LogUtil.error('a', // don't\n  uri, 'b');",
      }),
    ).toContain("a/B.js: <comment in the statement>");
  });

  it("finds a use of LogUtil or console that is not a plain member call, and not a plain one", () => {
    expect(
      unreadableLogUtilUses({
        "a/B.js":
          "const log = LogUtils_1.LogUtil.error; LogUtils_1.LogUtil.warn('x'); LogUtil.error.call(null, u); LogUtil['error'](u);",
      }).length,
    ).toBe(3);
    expect(
      unreadableLogUtilUses({
        "a/B.js": "LogUtil.info(a); LogUtil.printStack(s); LogUtil.error(`x`);",
        "LogUtils.js": "class LogUtil {} exports.LogUtil = LogUtil;",
      }),
    ).toEqual([]);
    expect(
      unreadableConsoleUses({
        "a/B.js":
          "const c = console; c.log(x); console['log'](y); console.log(z);",
      }).length,
    ).toBe(2);
  });

  it("reads fixed text as printing nothing", () => {
    expect(
      errorValues({
        "a/B.js":
          "LogUtil.error('addCue failed, only VTTCue is supported');\nLogUtil.error(`MediaSource: type is empty`);",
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

  it("prints in its ERROR lines only values that were read and judged to carry no URL, URI or cue text", () => {
    // A new or changed value, or a reviewed name used in another file, fails this: read it, then add it to
    // REVIEWED_ERROR_VALUES with the reason it is safe.
    expect(errorValues(files)).toEqual([...REVIEWED_ERROR_VALUES].sort());
  });

  it("logs only through calls of LogUtil and console members that this audit can read", () => {
    expect(unreadableLogUtilUses(files)).toEqual([]);
    expect(unreadableConsoleUses(files)).toEqual([]);
  });

  it("resets its log level in one place, the player's constructor", () => {
    expect(initializers(files)).toEqual(["MediaPlayer.js"]);
  });
});
