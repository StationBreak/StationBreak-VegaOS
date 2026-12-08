// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// React Native's `AppState` is deprecated on Vega ("Do not use the AppState module provided through 'react-native'",
// https://developer.amazon.com/docs/react-native-vega/0.83/keplerappstate): the app uses the Kepler manager (`useKeplerAppStateManager`).
// A source scan, the repo's way of pinning a "nothing here does this".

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
const path = jest.requireActual<{ join(...parts: string[]): string }>("path");

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules" && entry.name !== "vendor")
        out.push(...sources(file));
    } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name)) {
      out.push(file);
    }
  }
  return out;
}

describe("the app's source", () => {
  it("never imports AppState from react-native", () => {
    const offenders = sources(__dirname).filter((file) => {
      const text = fs
        .readFileSync(file, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\/\/.*$/gm, "");
      return /import\s*\{[^}]*\bAppState\b[^}]*\}\s*from\s*"react-native"/.test(
        text,
      );
    });
    expect(offenders).toEqual([]);
  });
});
