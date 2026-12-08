// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// No PIN, hash or salt in any log or trace (the PIN pad's files): a source scan, the repo's way of pinning a "nothing here does this".

export {};
declare const __dirname: string;
const fs = jest.requireActual<{ readFileSync(f: string, e: "utf8"): string }>(
  "fs",
);
const path = jest.requireActual<{ join(...p: string[]): string }>("path");

const FILES = [
  "pinPad.ts",
  "pinPadSubmit.ts",
  "KidsPinPad.tsx",
  "useFamilyMode.ts",
];
const code = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

describe("the PIN pad's files", () => {
  for (const file of FILES) {
    it(`${file} never logs or traces`, () => {
      const text = code(fs.readFileSync(path.join(__dirname, file), "utf8"));
      expect(text).not.toMatch(/\bconsole\s*\./);
      expect(text).not.toMatch(/\btrace\s*\(/);
      expect(text).not.toMatch(/debugTrace/);
      expect(text).not.toMatch(/\bLogBox\b/);
    });
  }
});
