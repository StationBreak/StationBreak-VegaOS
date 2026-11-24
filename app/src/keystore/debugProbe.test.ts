import { DATA_DIR } from "../platform/filePort";
import { FakeCrypto, FakeFiles } from "./cryptoFileTesting";
import { AuthenticationFailed } from "./cryptoFileStore";
import {
  faultNameWord,
  keystoreWord,
  runProbe,
  type ProbeFaults,
  type ProbeLine,
} from "./debugProbe";
import { FakeNative } from "./testing";

declare const __dirname: string;
const fs = jest.requireActual<{
  readFileSync(file: string, encoding: "utf8"): string;
  readdirSync(
    dir: string,
    o: { withFileTypes: true },
  ): {
    name: string;
    isDirectory(): boolean;
  }[];
}>("fs");
const path = jest.requireActual<{ join(...p: string[]): string }>("path");

const WORD = /^[a-z][a-z0-9:_-]{0,39}$/;

async function probe(
  crypto: FakeCrypto | null,
  native: FakeNative | null,
  files = new FakeFiles(),
  faults: ProbeFaults = { last: null },
) {
  const lines: ProbeLine[] = [];
  await runProbe({ crypto, files, native, faults }, (stage, word) =>
    lines.push({ stage, word }),
  );
  return { lines, files };
}
const wordOf = (lines: ProbeLine[], stage: string) =>
  lines.find((l) => l.stage === stage)?.word;

describe("the debug probe", () => {
  it("a flipped IV byte 12 fails to authenticate, and the unflipped control opens", async () => {
    const { lines } = await probe(new FakeCrypto(), new FakeNative());
    expect(wordOf(lines, "probe:iv-control")).toBe("ok");
    expect(wordOf(lines, "probe:iv-flip")).toBe("securityerror");
  });

  it("flips exactly the 12th byte of the stored IV", async () => {
    const crypto = new FakeCrypto();
    const real = crypto.decrypt.bind(crypto);
    const seen: Uint8Array[] = [];
    crypto.decrypt = (key, nonce, aad, sealed) => {
      seen.push(nonce.slice());
      return real(key, nonce, aad, sealed);
    };
    await probe(crypto, null);
    const [control, flipped] = seen;
    const differing = [...control].flatMap((b, i) =>
      b === flipped[i] ? [] : [i],
    );
    expect(differing).toEqual([11]);
  });

  it("a control that opens to other bytes than the plaintext is a failed control", async () => {
    const crypto = new FakeCrypto();
    crypto.decrypt = async () => new TextEncoder().encode("something else");
    const { lines } = await probe(crypto, null);
    expect(wordOf(lines, "probe:iv-control")).toBe("failed");
    expect(wordOf(lines, "probe:iv-flip")).toBe("skipped");
  });

  it("a fault while saying one result cannot lose the keystore line", async () => {
    const lines: ProbeLine[] = [];
    await runProbe(
      {
        crypto: new FakeCrypto(),
        files: new FakeFiles(),
        native: new FakeNative(),
      },
      (stage, word) => {
        if (stage === "probe:iv-flip") throw new Error("say");
        lines.push({ stage, word });
      },
    );
    expect(wordOf(lines, "probe:keystore")).toBe("ok-tee");
  });

  it("an error code outside the known ones is error-other, never echoed", () => {
    expect(keystoreWord({ kind: "error", code: "badTag" as never })).toBe(
      "error-badtag",
    );
    expect(
      keystoreWord({ kind: "error", code: "Some Message 1.2.3.4" as never }),
    ).toBe("error-other");
  });

  it("says ok when the platform opens a record whose IV was changed (an IV not honoured in full)", async () => {
    const crypto = new FakeCrypto();
    crypto.decrypt = async () => new TextEncoder().encode("synthetic");
    expect(wordOf((await probe(crypto, null)).lines, "probe:iv-flip")).toBe(
      "ok",
    );
  });

  it("says other for any fault that is not an authentication failure", async () => {
    const crypto = new FakeCrypto();
    const real = crypto.decrypt.bind(crypto);
    let n = 0;
    crypto.decrypt = (...a) =>
      ++n === 1 ? real(...a) : Promise.reject(new Error("io"));
    expect(wordOf((await probe(crypto, null)).lines, "probe:iv-flip")).toBe(
      "other",
    );
  });

  it("a control that does not open is reported, and no flip verdict is read into it", async () => {
    const crypto = new FakeCrypto();
    crypto.decrypt = () => Promise.reject(new AuthenticationFailed());
    const { lines } = await probe(crypto, null);
    expect(wordOf(lines, "probe:iv-control")).toBe("failed");
    expect(wordOf(lines, "probe:iv-flip")).toBe("skipped");
  });

  it("getRandom(12): ok for 12 bytes, unavailable for a failure", async () => {
    expect(
      wordOf((await probe(new FakeCrypto(), null)).lines, "probe:getrandom"),
    ).toBe("ok");
    const crypto = new FakeCrypto();
    crypto.failRandom = () => Promise.reject(new Error("no"));
    expect(wordOf((await probe(crypto, null)).lines, "probe:getrandom")).toBe(
      "unavailable",
    );
  });

  it("without the crypto port it reports unavailable and does not throw", async () => {
    const { lines } = await probe(null, null);
    expect(wordOf(lines, "probe:getrandom")).toBe("unavailable");
    expect(wordOf(lines, "probe:iv-flip")).toBe("skipped");
  });

  it("the keystore line is a fixed word from what the module reports", async () => {
    const word = async (n: FakeNative | null) =>
      wordOf((await probe(new FakeCrypto(), n)).lines, "probe:keystore");
    expect(await word(null)).toBe("module-absent");
    const native = new FakeNative();
    expect(await word(native)).toBe("ok-tee");
    native.availability = { ...native.availability, level: "software" };
    expect(await word(native)).toBe("ok-software");
    native.availability = { contract: 1, status: "unavailable", level: "none" };
    expect(await word(native)).toBe("unavailable-none");
    native.availability = {
      contract: 1,
      status: "unavailable",
      level: "weird",
    };
    expect(await word(native)).toBe("unavailable-other");
    const failing = new FakeNative();
    failing.override.available = () => Promise.reject(new Error("keyMissing"));
    expect(await word(failing)).toBe("error-keymissing");
    const odd = new FakeNative();
    odd.override.available = () => Promise.reject(new Error("anything at all"));
    expect(await word(odd)).toBe("error-failed");
  });

  it("every line is a fixed word, and no byte of the nonce, key, record or text is in it", async () => {
    const crypto = new FakeCrypto();
    const { lines } = await probe(crypto, new FakeNative());
    const secrets = [...crypto.nonces, ...crypto.keys];
    expect(lines.length).toBeGreaterThanOrEqual(4);
    for (const l of lines) {
      expect(WORD.test(l.stage)).toBe(true);
      expect(WORD.test(l.word)).toBe(true);
      for (const s of secrets) expect(l.word).not.toContain(s);
    }
  });

  it("uses only its own probe file, removes it, and never touches the session slots", async () => {
    const { files } = await probe(new FakeCrypto(), new FakeNative());
    expect(files.files.size).toBe(0);
    const touched = new Set(files.log.map((l) => l.split(" ")[1]));
    expect([...touched]).toEqual([`${DATA_DIR}/probe-iv.kv`]);
  });

  it("removes its file even when the decrypt faults", async () => {
    const crypto = new FakeCrypto();
    crypto.decrypt = () => Promise.reject(new Error("io"));
    const { files } = await probe(crypto, null);
    expect(files.files.size).toBe(0);
  });
});

describe("naming the platform's fault when iv-flip is other", () => {
  const rejectingFlip = (
    faults: ProbeFaults,
    name: string,
    where: "build" | "decrypt" | "ivsize",
  ) => {
    const crypto = new FakeCrypto();
    const real = crypto.decrypt.bind(crypto);
    let n = 0;
    crypto.decrypt = (...a) => {
      if (++n === 1) return real(...a);
      const e = Object.assign(
        new Error("a message that must never be logged"),
        { name },
      );
      faults.last = { stage: where, rejection: e };
      return Promise.reject(e);
    };
    return crypto;
  };

  it.each([
    ["OperationError", "operationerror"],
    ["InvalidAccessError", "invalidaccesserror"],
    ["DataError", "dataerror"],
    ["NotSupportedError", "notsupportederror"],
    ["TypeError", "typeerror"],
    ["RangeError", "rangeerror"],
    ["InvalidArgumentError", "invalidargumenterror"],
  ])("a %s is named, with where it was thrown", async (name, word) => {
    const faults: ProbeFaults = { last: null };
    const { lines } = await probe(
      rejectingFlip(faults, name, "decrypt"),
      null,
      new FakeFiles(),
      faults,
    );
    expect(wordOf(lines, "probe:iv-flip")).toBe("other");
    expect(wordOf(lines, "probe:iv-fault")).toBe(word);
    expect(wordOf(lines, "probe:iv-where")).toBe("decrypt");
  });

  it("says where for each stage", async () => {
    for (const where of ["build", "decrypt", "ivsize"] as const) {
      const faults: ProbeFaults = { last: null };
      const { lines } = await probe(
        rejectingFlip(faults, "OperationError", where),
        null,
        new FakeFiles(),
        faults,
      );
      expect(wordOf(lines, "probe:iv-where")).toBe(where);
    }
  });

  it("a name outside the list is unknown, and its text and message are never in a line", async () => {
    const faults: ProbeFaults = { last: null };
    const { lines } = await probe(
      rejectingFlip(faults, "Some Odd Name 10.0.0.5", "decrypt"),
      null,
      new FakeFiles(),
      faults,
    );
    expect(wordOf(lines, "probe:iv-fault")).toBe("unknown");
    expect(JSON.stringify(lines)).not.toMatch(/10\.0\.0\.5|must never/);
  });

  it("no observed fault gives unknown for both words", async () => {
    const crypto = new FakeCrypto();
    const real = crypto.decrypt.bind(crypto);
    let n = 0;
    crypto.decrypt = (...a) =>
      ++n === 1 ? real(...a) : Promise.reject(new Error("io"));
    const { lines } = await probe(crypto, null);
    expect(wordOf(lines, "probe:iv-fault")).toBe("unknown");
    expect(wordOf(lines, "probe:iv-where")).toBe("unknown");
  });

  it("securityerror and ok say no fault words", async () => {
    const { lines } = await probe(new FakeCrypto(), null);
    expect(wordOf(lines, "probe:iv-flip")).toBe("securityerror");
    expect(wordOf(lines, "probe:iv-fault")).toBeUndefined();
  });

  it("faultNameWord maps only the closed list", () => {
    expect(
      faultNameWord(Object.assign(new Error("x"), { name: "SecurityError" })),
    ).toBe("securityerror");
    expect(faultNameWord("a string")).toBe("unknown");
    expect(faultNameWord(null)).toBe("unknown");
    expect(faultNameWord({ name: 42 })).toBe("unknown");
  });
});

describe("the probe is debug-only (source pins)", () => {
  const src = path.join(__dirname, "..");
  const read = (...p: string[]) =>
    fs.readFileSync(path.join(src, ...p), "utf8");

  it("index.js requires it only under the literal __DEV__", () => {
    const entry = fs.readFileSync(path.join(src, "..", "index.js"), "utf8");
    expect(entry).toMatch(
      /if \(__DEV__\) \{\s*require\("\.\/src\/keystore\/debugProbe"\)\.startProbe\(\);\s*\}/,
    );
  });

  it("no source under src names it (only index.js does)", () => {
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (e.name !== "vendor" && e.name !== "node_modules") walk(full);
        } else if (
          /\.(ts|tsx|js|jsx)$/.test(e.name) &&
          !/\.test\./.test(e.name)
        ) {
          if (/debugProbe/.test(fs.readFileSync(full, "utf8"))) {
            found.push(full.slice(src.length + 1));
          }
        }
      }
    };
    walk(src);
    expect(found).toEqual([]); // only index.js, pinned above
  });

  it("never names the session's storage key or its slot paths", () => {
    const text = read("keystore", "debugProbe.ts");
    expect(text).not.toMatch(
      /SESSION_STORAGE_KEY|storageKeyFor|pathOf|stationbreak\./,
    );
  });

  it("startProbe does nothing in a release build", () => {
    expect(read("keystore", "debugProbe.ts")).toMatch(
      /export function startProbe\(\): void \{\s*if \(!__DEV__\) return;/,
    );
  });
});
