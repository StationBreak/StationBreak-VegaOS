// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// #164 B5: Amazon lists `com.amazon.audio.system` (and `com.amazon.audio.control`) as the services "for all
// AudioManager API clients" (the Vega media player requirements, 2.0). This app has no such client: its sound goes through
// the w3cmedia player, which asks the platform for audio focus itself (audiofocus* events, #199), and the manifest wants
// `audio.stream` and `audio.control` only. This scan keeps that true: the day a file names the AudioManager API, the
// manifest must declare `com.amazon.audio.system` in the same change, or this fails.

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

// The audio management API's package and classes (the package is @amazon-devices/keplerscript-audio-lib).
const AUDIO_MANAGER_API =
  /keplerscript-audio-lib|\bAudioManager\b|\bAudioFocusManager\b|\bAudioFocusSession\b/;

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "vendor") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sources(full));
    else if (/\.(ts|tsx|js)$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe("the AudioManager API (#164 B5)", () => {
  const appSrc = __dirname;
  const manifest = fs.readFileSync(
    path.join(appSrc, "..", "manifest.toml"),
    "utf8",
  );
  const users = sources(appSrc)
    .filter((f) => !f.endsWith("noAudioManager.test.ts"))
    .filter((f) => AUDIO_MANAGER_API.test(fs.readFileSync(f, "utf8")))
    .map((f) => path.relative(appSrc, f));

  it("is used by no file, or the manifest declares com.amazon.audio.system", () => {
    if (users.length === 0) return;
    expect({
      users,
      declared: manifest.includes("com.amazon.audio.system"),
    }).toEqual({ users, declared: true });
  });

  it("the scan sees the names it looks for", () => {
    expect(AUDIO_MANAGER_API.test("import { AudioManager } from 'x'")).toBe(
      true,
    );
    expect(
      AUDIO_MANAGER_API.test(
        'require("@amazon-devices/keplerscript-audio-lib")',
      ),
    ).toBe(true);
    expect(AUDIO_MANAGER_API.test("audiofocuslost")).toBe(false);
  });

  it("the manifest wants the audio services the player needs", () => {
    expect(manifest).toContain('id = "com.amazon.audio.stream"');
    expect(manifest).toContain('id = "com.amazon.audio.control"');
  });
});
