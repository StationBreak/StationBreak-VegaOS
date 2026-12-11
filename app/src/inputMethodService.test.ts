// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The Vega on-screen keyboard is a system service the app must want in manifest.toml
// (https://developer.amazon.com/docs/vega/2.0/enable-keyboard). Without it a TextInput takes focus and Select opens nothing:
// the 0.1.0 build 1 test build shipped that way and its sign-in fields could not be typed in. This scan keeps it true: while
// any source renders a TextInput, the manifest must want `com.amazon.inputmethod.service`.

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
    if (entry.name === "node_modules" || entry.name === "vendor") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sources(full));
    else if (
      /\.(ts|tsx)$/.test(entry.name) &&
      !/\.test\.tsx?$/.test(entry.name)
    )
      out.push(full);
  }
  return out;
}

// Each `[[wants.service]]` entry's id, read entry by entry (a commented-out line does not count).
function wantedServices(manifest: string): string[] {
  const ids: string[] = [];
  let inService = false;
  for (const raw of manifest.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("[")) inService = line === "[[wants.service]]";
    const id = /^id\s*=\s*"([^"]+)"$/.exec(line);
    if (inService && id !== null) ids.push(id[1]);
  }
  return ids;
}

describe("the on-screen keyboard service", () => {
  const manifest = fs.readFileSync(
    path.join(__dirname, "..", "manifest.toml"),
    "utf8",
  );

  it("the app renders a TextInput (else this check guards nothing)", () => {
    const users = sources(__dirname).filter((f) =>
      /<TextInput\b/.test(fs.readFileSync(f, "utf8")),
    );
    expect(users.length).toBeGreaterThan(0);
  });

  it("is wanted in manifest.toml", () => {
    expect(wantedServices(manifest)).toContain(
      "com.amazon.inputmethod.service",
    );
  });

  it("reads only real [[wants.service]] entries", () => {
    expect(
      wantedServices(
        '[[wants.service]]\n# id = "a"\nid = "b"\n[[offers.service]]\nid = "c"\n',
      ),
    ).toEqual(["b"]);
  });
});
