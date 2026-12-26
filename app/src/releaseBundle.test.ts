export {};
// The release bundle holds none of the debug-only probe (keystore/debugProbe.ts), and the debug bundle does (so the check
// can fail). It builds both with Metro, as `react-native bundle`; no Vega SDK is needed for that. Source pins alone only look
// at the text; this looks at what would ship.

declare const __dirname: string;
const cp = jest.requireActual<{
  execFile(
    file: string,
    args: string[],
    options: { cwd: string },
    callback: (error: Error | null) => void,
  ): void;
}>("child_process");
const fs = jest.requireActual<{
  mkdtempSync(prefix: string): string;
  readFileSync(file: string, encoding: "utf8"): string;
  rmSync(file: string, o: { recursive: true; force: true }): void;
}>("fs");
const os = jest.requireActual<{ tmpdir(): string }>("os");
const path = jest.requireActual<{ join(...p: string[]): string }>("path");

const APP = path.join(__dirname, "..");
const FORCED_TRACE = /guide:nextday["',\s]+(forced|ignored-asked)/;
const PROBE_STRINGS = [
  "probe:iv-flip",
  "probe:getrandom",
  "probe-iv",
  "debugProbe",
  // The Kids Mode lock's PBKDF2 probe (kids/debugPbkdfProbe.ts).
  "probe:pbkdf",
  "probe:digest",
  "debugPbkdfProbe",
];

function bundle(dev: boolean, out: string): Promise<string> {
  return new Promise((resolve, reject) => {
    cp.execFile(
      path.join(APP, "node_modules", ".bin", "react-native"),
      [
        "bundle",
        "--entry-file",
        "index.js",
        "--platform",
        "android",
        "--dev",
        String(dev),
        "--minify",
        "false",
        "--bundle-output",
        out,
      ],
      { cwd: APP },
      (error) =>
        error ? reject(error) : resolve(fs.readFileSync(out, "utf8")),
    );
  });
}

describe("the debug probe and the release bundle", () => {
  it("is in the debug bundle and not in the release bundle", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sb-bundle-"));
    try {
      const [dev, release] = await Promise.all([
        bundle(true, path.join(dir, "dev.js")),
        bundle(false, path.join(dir, "release.js")),
      ]);
      // The debug bundle has it, so a release bundle without it means something.
      expect(dev).toContain("probe:iv-flip");
      expect(dev).toContain("probe-iv");
      expect(dev).toContain("probe:pbkdf-module");
      expect(dev).toContain("probe:digest-count");
      expect(PROBE_STRINGS.filter((s) => release.includes(s))).toEqual([]);
      // The debug corner marker and the JS stall watch: in the debug bundle only.
      // Their own functions, as a comment or a folded name in LiveScreen may still say the file's name.
      for (const name of [
        "function DebugMarker(",
        "function startStallWatch(",
      ]) {
        expect(dev).toContain(name);
        expect(release).not.toContain(name);
      }
      // The guide's debug trigger for the next day (the colour key, Guide.tsx): in the debug bundle, folded away in release.
      expect(dev).toMatch(FORCED_TRACE);
      expect(release).not.toMatch(FORCED_TRACE);
      // The debug sign-in preset (a git-ignored file that can hold a throwaway password): required only under the literal __DEV__, so the
      // release bundle does not name it (docs/design/secret-store.md, #262; signin/debugPreset.test.ts pins the source side).
      expect(dev).toContain("exports.DEBUG_PRESET_RAW");
      expect(release).not.toContain("exports.DEBUG_PRESET_RAW");
      // "Use demo data" (App.tsx, behind the literal __DEV__): its handler is in the debug bundle only, so release shows no button.
      expect(dev).toContain("demo:start");
      expect(release).not.toContain("demo:start");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 240_000);
});
