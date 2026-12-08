// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Source scans for the crypto-file backend (docs/design/secret-store.md §4b): what its files may and may not name. Node's
// `fs` and `path` come through `requireActual`, as in noStorage.test.ts.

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

const codeAt = (full: string): string =>
  fs
    .readFileSync(full, "utf8")
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .join("\n");
const code = (file: string): string => codeAt(path.join(__dirname, file));

describe("the crypto-file backend's sources", () => {
  const files = ["cryptoFileStore.ts", "keplerCryptoPorts.ts"];

  it("never reach for Math.random, a console, or any other source of randomness", () => {
    for (const file of files) {
      const text = code(file);
      expect({
        file,
        hit: /Math\.random|console\.|getRandomValues|randomUUID/.exec(
          text,
        )?.[0],
      }).toEqual({
        file,
        hit: undefined,
      });
    }
  });

  it("take randomness only from the Crypto instance's getRandom", () => {
    const text = code("keplerCryptoPorts.ts");
    const calls = text.match(/\.getRandom\(/g) ?? [];
    expect(calls).toHaveLength(1);
    expect(text).toContain("crypto.getRandom(");
    expect(text).not.toMatch(/\bkc\.getRandom|keplerCrypto\.getRandom/);
  });

  it("are the only app sources that name keplercrypto or the file system package", () => {
    const root = path.join(__dirname, "..");
    const found: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== "vendor" && entry.name !== "node_modules")
            walk(full);
        } else if (
          /\.(ts|tsx)$/.test(entry.name) &&
          !/\.test\./.test(entry.name)
        ) {
          if (
            /@amazon-devices\/(keplercrypto|kepler-file-system)/.test(
              codeAt(full),
            )
          ) {
            found.push(path.relative(root, full));
          }
        }
      }
    };
    walk(root);
    expect(found.sort()).toEqual([
      "keystore/keplerCryptoPorts.ts",
      // The debug-only PBKDF2 probe: reads the digest list and times the lock's derive path; prints fixed words only.
      "kids/debugPbkdfProbe.ts",
      // The Kids Mode lock's PBKDF2 port (docs/design/kids-lock-pin-storage.md): reviewed, and it reads no keystore module.
      "kids/pbkdfPort.ts",
      "platform/filePort.ts",
    ]);
  });
});
