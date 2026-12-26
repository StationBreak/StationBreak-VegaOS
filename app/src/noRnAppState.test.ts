// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// React Native's `AppState` is deprecated on Vega ("Do not use the AppState module provided through 'react-native'",
// https://developer.amazon.com/docs/react-native-vega/0.83/keplerappstate): the app uses the Kepler manager (`useKeplerAppStateManager`).
// A source scan, the repo's way of pinning a "nothing here does this". It looks at the code of every app source file (comments and string
// contents aside), and the app's entry file.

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

/** `text` with comments removed and the contents of strings and templates blanked (the quotes stay), so neither can hide or fake a match. */
export function code(text: string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];
    if (c === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") i++;
    } else if (c === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end === -1 ? text.length : end + 2;
    } else if (c === '"' || c === "'" || c === "`") {
      // A string: only a react-native module name keeps its text (the scan needs it); every other string is blanked.
      let j = i + 1;
      while (j < text.length && text[j] !== c) j += text[j] === "\\" ? 2 : 1;
      const body = text.slice(i + 1, j);
      out += c + (body.startsWith("react-native") ? body : "") + c;
      i = j + 1;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

const RN = /['"`]react-native(?:\/[^'"`]*)?['"`]/;

/**
 * `text` with only the comments taken out, found the plain way: a block comment, or a `//` that starts a line or follows whitespace (so the
 * `//` of a URL in a string stays). It does not read strings, regexes, JSX text or templates at all, so nothing in them can blank code.
 */
export function withoutComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
}

/**
 * Whether `text` reaches react-native's AppState in any way. Two looks, either is enough:
 * 1. the careful one (`code`): a file that loads `react-native` and names `AppState`, or loads a deep `react-native/Libraries/AppState` path;
 * 2. the blunt one: ANY `AppState` word outside a comment in a file that mentions `react-native` at all. It may flag a string or a type that
 *    only says the word (visible, and fixed by naming it otherwise), and it cannot be blinded by an apostrophe in JSX text or a quote in
 *    a regex that the careful look's stripper would misread.
 */
export function usesRnAppState(text: string): boolean {
  const c = code(text);
  if (/['"`]react-native\/Libraries\/AppState[^'"`]*['"`]/.test(c)) return true;
  if (RN.test(c) && /\bAppState\b/.test(c)) return true;
  return (
    /react-native/.test(text) && /\bAppState\b/.test(withoutComments(text))
  );
}

const SKIP = new Set(["node_modules", "vendor"]);
function sources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP.has(entry.name)) out.push(...sources(file));
    } else if (
      /\.(ts|tsx|js|jsx)$/.test(entry.name) &&
      !/\.test\./.test(entry.name)
    ) {
      out.push(file);
    }
  }
  return out;
}

describe("the app's source", () => {
  it("never reaches AppState through react-native (the entry file included)", () => {
    const files = [
      ...sources(path.join(__dirname)),
      path.join(__dirname, "..", "index.js"),
    ];
    // The scan must have looked at the app: a wrong path would pass an empty scan.
    expect(files.length).toBeGreaterThan(160);
    expect(files.some((f) => f.endsWith("index.js"))).toBe(true);
    const offenders = files.filter((f) =>
      usesRnAppState(fs.readFileSync(f, "utf8")),
    );
    expect(offenders).toEqual([]);
  });
});

describe("what the scan catches (each form, and what it must leave alone)", () => {
  const caught: [string, string][] = [
    [
      "a template-literal require",
      "const s = require(`react-native`).AppState;",
    ],
    [
      "an apostrophe in JSX text before it (the careful look misreads it)",
      'const a = <p>don\'t</p>;\nconst s = require("react-native").AppState;',
    ],
    [
      "a quote inside a regex before it",
      'const r = /"/;\nconst s = require("react-native").AppState;',
    ],
    [
      "a string that only says the word (blunt look: a visible false positive)",
      'import { View } from "react-native";\nconst t = "AppState";',
    ],
    ["a named import", 'import { AppState } from "react-native";'],
    [
      "a named import among others, single quotes",
      "import { View, AppState } from 'react-native';",
    ],
    [
      "a default and a named import",
      'import RN, { AppState } from "react-native";',
    ],
    [
      "a namespace import, then RN.AppState",
      'import * as RN from "react-native";\nRN.AppState.currentState;',
    ],
    [
      "a require, then .AppState",
      'const s = require("react-native").AppState;',
    ],
    ["a destructured require", 'const { AppState } = require("react-native");'],
    [
      "a multi-line import",
      'import {\n  View,\n  AppState,\n} from "react-native";',
    ],
    [
      "a deep import",
      'import AppState from "react-native/Libraries/AppState/AppState";',
    ],
    [
      "a deep require",
      'const A = require("react-native/Libraries/AppState/AppState");',
    ],
    [
      "a type import",
      'import type { AppStateStatus } from "react-native";\nconst x: AppState = 1;',
    ],
    [
      "code after a // inside a string",
      'const u = "http://x"; import { AppState } from "react-native";',
    ],
  ];
  it.each(caught)("catches %s", (_name, text) => {
    expect(usesRnAppState(text)).toBe(true);
  });

  const left: [string, string][] = [
    [
      "a comment that names AppState",
      '// AppState is deprecated\nimport { View } from "react-native";',
    ],
    ["a block comment", '/* AppState */ import { View } from "react-native";'],
    [
      "the Kepler manager",
      'import { useKeplerAppStateManager } from "@amazon-devices/react-native-kepler";',
    ],
    [
      "a name that only contains it",
      'import { View } from "react-native";\nconst MyAppStateX = 1;',
    ],
  ];
  it.each(left)("leaves %s alone", (_name, text) => {
    // A string holding AppState is blanked to nothing the scan reads only when it is not a module name; the last two are the nearest misses.
    expect(usesRnAppState(text)).toBe(false);
  });
});
