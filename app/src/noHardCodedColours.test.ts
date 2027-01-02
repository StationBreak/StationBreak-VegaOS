// This file is a module (it exports nothing, but the empty export keeps `__dirname` below out of the global scope).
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

// Guard for Appearance (Settings S2): every colour the app draws is a token of the viewer's palette (layout/guideTheme.ts: Fire's Dark and Light),
// so a screen that is drawn with a colour written into its style stays Dark when the viewer chooses Light. This fails the moment a source file
// writes a colour (a #hex or an rgb/rgba/hsl call) outside the places that may: the palette itself, and the few that are black or debug-only on
// purpose. A new place is added to the list below on purpose, with its reason.
const ALLOWED: Readonly<Record<string, string>> = {
  "layout/guideTheme.ts": "the palette itself: Fire's Dark and Light tokens",
  "layout/setTheme.ts":
    "the redesign's palette: Fire's SetColors, Night and Day, and its rim stops",
  "stan/stanStyle.ts": "Stan's own colours: Fire's StanPalette, Dark and Paper",
  "live/LiveScreen.tsx":
    "the ground behind the picture: black in every appearance (a literal black)",
  "live/DebugMarker.tsx":
    "debug builds only, not viewer-facing: a yellow chip over black",
  "set/SetKeyHints.tsx":
    "the set's key cap fill, dark in every appearance (Fire CapStart, CapEnd)",
  "set/SetWordmark.tsx":
    "the wordmark's own cream, ink and orange, as Fire's drawables",
  "set/StanBezel.tsx":
    "the jade bezel's own greens, as Fire's StanBezel, in every appearance",
  "live/userGuideQr.ts":
    "the QR code's tile and ink, the same in both appearances, as Fire's drawable (a camera may not read it inverted)",
};

/** The app's own source (ts and tsx): no tests, no vendored code, no type declarations. */
function appSources(): string[] {
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "vendor" && entry.name !== "node_modules") {
          walk(full);
        }
      } else if (
        /\.(ts|tsx)$/.test(entry.name) &&
        !/\.test\./.test(entry.name) &&
        !/\.d\.ts$/.test(entry.name)
      ) {
        files.push(full);
      }
    }
  };
  walk(__dirname);
  return files;
}

/** The colour literals in `text`: a #hex of 3, 4, 6 or 8 digits, an rgb(, rgba(, hsl( or hsla( call, or a colour name given to a colour prop, outside comments. */
function colourLiterals(text: string): string[] {
  const out: string[] = [];
  // Comments are not code: a block or a line comment may say "#124" (an issue) or show a colour.
  const code = text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
  for (const match of code.matchAll(
    /["'`](#[0-9a-fA-F]{3,8})["'`]|\b(?:rgba?|hsla?)\s*\(|\b[A-Za-z]*[Cc]olor\s*:\s*["'`](white|black|red|green|blue|gr[ae]y|yellow|orange|purple|pink|cyan|magenta|navy|teal|silver|gold)["'`]/g,
  )) {
    out.push(match[1] ?? match[2] ?? match[0]);
  }
  return out;
}

describe("no colour is written into a screen's style (Appearance, Settings S2)", () => {
  it("only the palette and the few black or debug-only places write a colour", () => {
    const found: Record<string, string[]> = {};
    for (const file of appSources()) {
      const literals = colourLiterals(fs.readFileSync(file, "utf8"));
      if (literals.length > 0) {
        found[path.relative(__dirname, file)] = literals;
      }
    }
    const unexpected = Object.keys(found).filter((f) => !(f in ALLOWED));
    expect({ unexpected, found: unexpected.map((f) => found[f]) }).toEqual({
      unexpected: [],
      found: [],
    });
  });

  it("every place that is allowed still has a reason and still writes a colour (a stale entry is removed)", () => {
    const writes = new Set<string>();
    for (const file of appSources()) {
      if (colourLiterals(fs.readFileSync(file, "utf8")).length > 0) {
        writes.add(path.relative(__dirname, file));
      }
    }
    const stale = Object.keys(ALLOWED).filter((f) => !writes.has(f));
    expect(stale).toEqual([]);
    for (const reason of Object.values(ALLOWED)) {
      expect(reason.length).toBeGreaterThan(10);
    }
  });

  it("sees a colour in the shapes a screen would write one (the scanner itself is checked)", () => {
    expect(colourLiterals('const a = { color: "#fff" };')).toEqual(["#fff"]);
    expect(colourLiterals("const a = { color: '#FF9F1C' };")).toEqual([
      "#FF9F1C",
    ]);
    expect(colourLiterals("backgroundColor: `#10141899`")).toEqual([
      "#10141899",
    ]);
    expect(colourLiterals('x: "rgba(8, 10, 18, 0.9)"')).toEqual(["rgba("]);
    expect(colourLiterals('x: "hsl(10, 20%, 30%)"')).toEqual(["hsl("]);
    expect(colourLiterals('x: { backgroundColor: "white" }')).toEqual([
      "white",
    ]);
    expect(colourLiterals("x: { color: 'grey' }")).toEqual(["grey"]);
    // Not colours: "transparent", a name that is not a colour prop's value, an issue number in a comment, a hash in a url, a word.
    expect(colourLiterals("// the guide (#124) and #fff in a comment")).toEqual(
      [],
    );
    expect(colourLiterals("/* #fff */ const a = 1;")).toEqual([]);
    expect(colourLiterals('const u = "a#b"; const t = "transparent";')).toEqual(
      [],
    );
    expect(
      colourLiterals('x: { color: "transparent" }, label: "white"'),
    ).toEqual([]);
  });
});
