// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The Kids Mode lock's debug-only PBKDF2 probe: what it says for each outcome, that it prints only fixed words and whole numbers (never a derived
// byte, the test input or a message), and that it is debug-only (index.js requires it under the literal __DEV__; the release bundle has none of it:
// releaseBundle.test.ts). Fakes only; the real module is a device check.

import type { PbkdfPort, PinAlg } from "@stationbreak/core";
import {
  digestWord,
  errorWord,
  runPbkdfProbe,
  type PbkdfProbeDeps,
} from "./debugPbkdfProbe";

declare const __dirname: string;
const fs = jest.requireActual<{ readFileSync(f: string, e: "utf8"): string }>(
  "fs",
);
const path = jest.requireActual<{ join(...p: string[]): string }>("path");

const SECRET_BYTE = 0xab;

function fakePort(
  over: Partial<PbkdfPort> & { listed?: readonly PinAlg[] } = {},
): PbkdfPort & {
  derives: { alg: PinAlg; pin: string; rounds: number; length: number }[];
} {
  const derives: {
    alg: PinAlg;
    pin: string;
    rounds: number;
    length: number;
  }[] = [];
  return {
    derives,
    supportedAlgs:
      over.supportedAlgs ?? (async () => over.listed ?? ["sha256"]),
    derive:
      over.derive ??
      (async (alg, pin, _salt, rounds, length) => {
        derives.push({ alg, pin, rounds, length });
        return new Uint8Array(length).fill(SECRET_BYTE);
      }),
    randomBytes: async () => new Uint8Array(16),
  };
}

function deps(over: Partial<PbkdfProbeDeps> = {}): PbkdfProbeDeps {
  let t = 1000;
  return {
    digestNames: () => ["Sha256", "Sha384", "Sha512"],
    port: fakePort(),
    // Each call 7 ms later, so a timed run reads 7.
    now: () => (t += 7),
    ...over,
  };
}

async function lines(d: PbkdfProbeDeps): Promise<string[]> {
  const out: string[] = [];
  await runPbkdfProbe(d, (stage, word, n) =>
    out.push(`${stage} ${word}${n === undefined ? "" : ` ${n}`}`),
  );
  return out;
}

describe("what the PBKDF2 probe says", () => {
  it("lists the digests the platform lists and times the real derive path for the ones the lock may use", async () => {
    const port = fakePort();
    expect(await lines(deps({ port }))).toEqual([
      "probe:pbkdf-module loaded",
      "probe:digest-count listed 3",
      "probe:digest sha256",
      "probe:digest sha384",
      "probe:digest sha512",
      "probe:pbkdf sha1-unlisted",
      "probe:pbkdf sha256-ok",
      "probe:pbkdf-ms sha256 7",
      "probe:pbkdf-ms sha256 7",
      "probe:pbkdf-ms sha256 7",
      "probe:pbkdf done",
    ]);
    // 1 warm-up and 3 timed runs, at the lock's rounds and key length, on the fixed test input only.
    expect(port.derives).toHaveLength(4);
    expect(
      port.derives.every(
        (d) =>
          d.alg === "sha256" &&
          d.rounds === 10_000 &&
          d.length === 20 &&
          d.pin === "test",
      ),
    ).toBe(true);
  });

  it("times both digests when the platform lists SHA-1 too", async () => {
    const out = await lines(
      deps({
        port: fakePort({ listed: ["sha1", "sha256"] }),
        digestNames: () => ["Sha1", "Sha256"],
      }),
    );
    expect(out).toContain("probe:pbkdf sha1-ok");
    expect(out).toContain("probe:pbkdf sha256-ok");
    expect(out.filter((l) => l.startsWith("probe:pbkdf-ms sha1"))).toHaveLength(
      3,
    );
  });

  it("says the module is absent, and stops", async () => {
    expect(
      await lines({ digestNames: null, port: null, now: () => 0 }),
    ).toEqual(["probe:pbkdf-module module-absent"]);
  });

  it("reports a derive that fails as a word from the closed table, and goes on to the next digest", async () => {
    const named = (name: string) =>
      Object.assign(new Error("secret detail 1234"), { name });
    const port = fakePort({
      listed: ["sha1", "sha256"],
      derive: async (alg) => {
        if (alg === "sha1") throw named("InvalidArgumentError");
        return new Uint8Array(20);
      },
    });
    const out = await lines(deps({ port }));
    expect(out).toContain("probe:pbkdf sha1-error-invalidargument");
    expect(out).toContain("probe:pbkdf sha256-ok");
    expect(out.join("\n")).not.toContain("secret detail");
  });

  it("a key the platform refuses, a wrong length and an unlisted digest each have their own word", () => {
    expect(
      errorWord(Object.assign(new Error("x"), { name: "SecurityError" })),
    ).toBe("error-security");
    expect(
      errorWord(Object.assign(new Error("x"), { name: "NotSupportedError" })),
    ).toBe("error-notsupported");
    expect(errorWord(new Error("derived length"))).toBe("error-length");
    expect(errorWord(new Error("digest not supported"))).toBe("error-unlisted");
    expect(errorWord(new Error("anything else, 0000"))).toBe("error-other");
    expect(errorWord("a string")).toBe("error-other");
    expect(errorWord(null)).toBe("error-other");
    expect(
      errorWord(Object.assign(new Error("x"), { name: "__proto__" })),
    ).toBe("error-other");
  });

  it("a digest name is a lower-case word or 'other', never a free string", () => {
    expect(digestWord("Sha256")).toBe("sha256");
    expect(digestWord("SHA-1")).toBe("sha-1");
    expect(digestWord("")).toBe("other");
    expect(digestWord("has space")).toBe("other");
    expect(digestWord("a".repeat(40))).toBe("other");
    expect(digestWord(5)).toBe("other");
    expect(digestWord("https://x")).toBe("other");
  });

  it("a platform that throws while listing digests says so with a word, and the timing still runs", async () => {
    const out = await lines(
      deps({
        digestNames: () => {
          throw Object.assign(new Error("m"), { name: "SecurityError" });
        },
      }),
    );
    expect(out).toContain("probe:digest-count error-security");
    expect(out).toContain("probe:pbkdf sha256-ok");
  });

  it("prints no derived byte, no test input and no number but counts and milliseconds", async () => {
    const out = (await lines(deps())).join("\n");
    expect(out).not.toMatch(/\b171\b|0xab|ab ab|test/i);
    for (const line of out.split("\n"))
      expect(line).toMatch(/^[a-z:-]+ [a-z0-9-]+( \d+)?$/);
  });
});

describe("the probe is debug-only", () => {
  it("startPbkdfProbe prints nothing, and does not even load the platform module, when __DEV__ is false", () => {
    const g = globalThis as unknown as { __DEV__: boolean };
    const before = g.__DEV__;
    g.__DEV__ = false;
    const spy = jest.spyOn(console, "log").mockImplementation(() => undefined);
    const loaded = jest.fn();
    try {
      jest.isolateModules(() => {
        jest.doMock("@amazon-devices/keplercrypto", () => {
          loaded();
          return {};
        });
        const probe =
          require("./debugPbkdfProbe") as typeof import("./debugPbkdfProbe");
        expect(() => probe.startPbkdfProbe()).not.toThrow();
      });
      expect(loaded).not.toHaveBeenCalled();
      expect(spy).not.toHaveBeenCalled();
    } finally {
      g.__DEV__ = before;
      spy.mockRestore();
      jest.dontMock("@amazon-devices/keplercrypto");
    }
  });

  it("in a debug build it waits for the launch to settle: nothing is loaded or printed until START_DELAY_MS has passed", async () => {
    jest.useFakeTimers();
    const spy = jest.spyOn(console, "log").mockImplementation(() => undefined);
    const loaded = jest.fn();
    try {
      await jest.isolateModulesAsync(async () => {
        jest.doMock("@amazon-devices/keplercrypto", () => {
          loaded();
          return {
            Crypto: class {
              getSupportedDigestAlgorithms() {
                return [{ name: "Sha256" }];
              }
            },
          };
        });
        const probe =
          require("./debugPbkdfProbe") as typeof import("./debugPbkdfProbe");
        probe.startPbkdfProbe();
        jest.advanceTimersByTime(probe.START_DELAY_MS - 1);
        expect(loaded).not.toHaveBeenCalled();
        jest.advanceTimersByTime(1);
        expect(loaded).toHaveBeenCalledTimes(1);
        for (let i = 0; i < 20; i++) await Promise.resolve();
        expect(
          spy.mock.calls.some((c) =>
            String(c[0]).includes("probe:pbkdf-module"),
          ),
        ).toBe(true);
      });
    } finally {
      jest.useRealTimers();
      spy.mockRestore();
      jest.dontMock("@amazon-devices/keplercrypto");
    }
  });

  it("index.js requires it only under the literal __DEV__, and no other source names it", () => {
    const root = path.join(__dirname, "..", "..");
    const entry = fs.readFileSync(path.join(root, "index.js"), "utf8");
    expect(entry).toMatch(
      /if \(__DEV__\) \{\s*require\("\.\/src\/kids\/debugPbkdfProbe"\)\.startPbkdfProbe\(\);\s*\}/,
    );
    const found: string[] = [];
    const walk = (dir: string): void => {
      const fsx = jest.requireActual<{
        readdirSync(
          d: string,
          o: { withFileTypes: true },
        ): { name: string; isDirectory(): boolean }[];
      }>("fs");
      for (const e of fsx.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (e.name !== "vendor" && e.name !== "node_modules") walk(full);
        } else if (
          /\.(ts|tsx|js)$/.test(e.name) &&
          !/\.test\./.test(e.name) &&
          e.name !== "debugPbkdfProbe.ts"
        ) {
          if (/debugPbkdfProbe/.test(fs.readFileSync(full, "utf8")))
            found.push(full);
        }
      }
    };
    walk(path.join(root, "src"));
    expect(found).toEqual([]);
  });
});
