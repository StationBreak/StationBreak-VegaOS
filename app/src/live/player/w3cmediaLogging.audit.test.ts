import * as fs from "fs";
import * as path from "path";

// An upgrade gate for what the media package (`@amazon-devices/react-native-w3cmedia`) can print (#149). The app turns
// the package's level down to NONE (release) or ERROR (debug) after every player (platformLogging.ts), which holds only
// while three things about the package stay true: it prints through `LogUtil` (so the level governs it) except for a few
// lines known to carry nothing sensitive; every VALUE an ERROR line prints has been read and judged to carry no URL, URI
// or cue text; and one place resets the level. The package is pinned to the version audited here, so an upgrade fails this
// test until its logging has been read again.
//
// What this covers is the npm copy under node_modules. On a stick the player's `LogUtils`, `LogLevel` and
// `LogLevelInitializer` come from the OS (the package's SystemModules list), which an OS update can change on its own, so
// the device check (VENDOR.md) must still confirm that no `api_key=`, URL or cue text reaches the device log.

const AUDITED_VERSION = "2.3.5";

/** Every value an ERROR line prints in 2.3.5, each read and judged to carry no URL, URI or cue text. */
const REVIEWED_ERROR_VALUES: readonly string[] = [
  // Fixed tags, numbers and ids.
  "DEBUG_TAG", // a constant tag string
  "_pitchMultiplier", // a number
  "fields.length", // a number
  "ret", // an append result code
  "this.sourceBufferId", // a numeric id
  "onCloseCallback.result.error_code", // a numeric error code
  "onCloseCallback.result.mpb_error", // a numeric error code
  // Mime types, codecs and capability configuration values: container and codec names, never a location.
  "codec",
  "mimeType",
  "mimeType.essence",
  "mimeType.type",
  "this.mimeType.type",
  "type",
  "configuration.audio.contentType",
  "configuration.video.contentType",
  "configuration.video.colorGamut",
  "configuration.video.hdrMetadataType",
  "configuration.video.transferFunction",
  // Error objects: from mime parsing and capability checks (W3CMediaCapabilitiesImpl) and from the native player-session
  // calls (PlayerSessionClient). Read for 2.3.5 and judged not to carry the playback URL; the one value here that is not a
  // fixed kind of text, so the device check looks for it first.
  "error",
];

/** A source file's name and text. */
type Files = Readonly<Record<string, string>>;

// One pass over the quoted parts: a string literal in any of the three quote styles (a quote inside another kind of
// quote is part of it), so stripping one kind cannot cut into another.
const LITERAL = /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g;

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

/** The distinct values the `LogUtil.error(...)` statements print, sorted. */
function errorValues(files: Files): string[] {
  const seen = new Set<string>();
  for (const text of Object.values(files)) {
    for (const match of text.matchAll(/LogUtil\.error\(([\s\S]*?)\);/g)) {
      for (const value of printedValues(match[1])) seen.add(value);
    }
  }
  return [...seen].sort();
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

  it("reads the values a statement prints: interpolations and non-literal arguments, over several lines", () => {
    expect(
      errorValues({
        "a/B.js":
          "LogUtil.error(`bad ${this.src_} in ${mediaUrl}`);\nLogUtil.error('x',\n  this.uri, fn(a, b));",
      }),
    ).toEqual(["fn(a, b)", "mediaUrl", "this.src_", "this.uri"]);
  });

  it("does not let an apostrophe inside a double-quoted message hide a value", () => {
    expect(
      errorValues({ "a/B.js": `LogUtil.error("can't", this.uri, 'x');` }),
    ).toEqual(["this.uri"]);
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
    // A new or changed value fails this: read it, then add it to REVIEWED_ERROR_VALUES with the reason it is safe.
    expect(errorValues(files)).toEqual([...REVIEWED_ERROR_VALUES].sort());
  });

  it("resets its log level in one place, the player's constructor", () => {
    expect(initializers(files)).toEqual(["MediaPlayer.js"]);
  });
});
