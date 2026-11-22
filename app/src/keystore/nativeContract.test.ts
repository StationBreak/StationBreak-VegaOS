// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The contract cannot drift (docs/design/secret-store.md §5): the C++ in native/keystore/kepler/ must carry the same
// version, method names and error codes as keystoreContract.ts, and keep the safety rules the design fixes there.
// These are regular expressions over the C++ source: they stand in for host unit tests, which cannot run without the
// SDK headers, so they are kept to the invariants (the contract, no what(), one getter, ACCEPT_SOFTWARE_KEYSTORE, the IV
// source). Nothing here runs the module; the device checks do.

declare const __dirname: string;
const fs = jest.requireActual<{
  readdirSync(dir: string): string[];
  readFileSync(file: string, encoding: "utf8"): string;
}>("fs");
const path = jest.requireActual<{ join(...parts: string[]): string }>("path");

import {
  KEYSTORE_CONTRACT_VERSION,
  KEYSTORE_ERROR_CODES,
  KEYSTORE_METHOD_ARITY,
  KEYSTORE_METHODS,
  KEYSTORE_RESULT_KEYS,
  KEYSTORE_STATUS_VALUES,
} from "./keystoreContract";

const KEPLER = path.join(
  __dirname,
  "..",
  "..",
  "..",
  "native",
  "keystore",
  "kepler",
);
const TURBO = path.join(KEPLER, "turbo-modules");

/** Code only: a comment must neither satisfy a check nor trip one. (No string in these files holds `//`.) */
function withoutComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

/** Every `.cpp` and `.h` under native/keystore/kepler, as one text per file, comments removed. */
function nativeSources(): Record<string, string> {
  const files: Record<string, string> = {};
  for (const dir of [KEPLER, TURBO]) {
    for (const name of fs.readdirSync(dir)) {
      if (/\.(cpp|h)$/.test(name)) {
        files[name] = withoutComments(
          fs.readFileSync(path.join(dir, name), "utf8"),
        );
      }
    }
  }
  return files;
}

const sources = nativeSources();
const all = Object.values(sources).join("\n");
const module_ = sources["StationBreakKeystore.cpp"] ?? "";

function matches(text: string, pattern: RegExp): string[] {
  return [...text.matchAll(pattern)].map((m) => m[1]);
}

/**
 * The text of the function `name` defined in the module source, from its signature to its matching closing brace
 * (counted, so it does not depend on the layout or on line endings). A call such as `name();` is not a definition.
 */
function bodyOf(name: string): string {
  const definition = new RegExp(`\\b${name}\\([^)]*\\)\\s*\\{`).exec(module_);
  if (definition === null) throw new Error(`no definition of ${name}`);
  let depth = 1;
  let end = definition.index + definition[0].length;
  while (end < module_.length && depth > 0) {
    if (module_[end] === "{") depth++;
    else if (module_[end] === "}") depth--;
    end++;
  }
  if (depth !== 0) throw new Error(`${name} has no closing brace`);
  return module_.slice(definition.index, end);
}

describe("native keystore contract", () => {
  it("finds the module sources", () => {
    expect(Object.keys(sources).sort()).toEqual([
      "AutoLinkInit.cpp",
      "StationBreakKeystore.cpp",
      "StationBreakKeystore.h",
    ]);
  });

  it("reports the contract version of keystoreContract.ts", () => {
    expect(matches(all, /kContractVersion\s*=\s*(\d+)\s*;/g)).toEqual([
      String(KEYSTORE_CONTRACT_VERSION),
    ]);
  });

  it("registers exactly the methods of KEYSTORE_METHODS, with their arity, each as a Promise", () => {
    const registered = [...module_.matchAll(/addMethod\("(\w+)", (\d+),/g)];
    expect(registered.map((m) => m[1]).sort()).toEqual(
      [...KEYSTORE_METHODS].sort(),
    );
    for (const [, name, arity] of registered) {
      expect(Number(arity)).toBe(
        KEYSTORE_METHOD_ARITY[name as keyof typeof KEYSTORE_METHOD_ARITY],
      );
    }
    for (const method of KEYSTORE_METHODS) {
      expect(all).toContain(`Promise ${method}(`);
    }
  });

  it("resolves available() and seal() with exactly the contract's keys and status values", () => {
    expect(matches(bodyOf("doAvailable"), /result\["(\w+)"\]/g).sort()).toEqual(
      [...KEYSTORE_RESULT_KEYS.available].sort(),
    );
    expect(matches(bodyOf("doSeal"), /result\["(\w+)"\]/g).sort()).toEqual(
      [...KEYSTORE_RESULT_KEYS.seal].sort(),
    );
    expect(
      matches(bodyOf("doAvailable"), /\bstatus = "(\w+)"/g).sort(),
    ).toEqual([...KEYSTORE_STATUS_VALUES].sort());
  });

  it("defines exactly the error codes of KEYSTORE_ERROR_CODES", () => {
    const defined = matches(
      module_,
      /constexpr const char\* ERR_\w+ = "(\w+)";/g,
    );
    expect([...defined].sort()).toEqual([...KEYSTORE_ERROR_CODES].sort());
  });

  it("rejects only with a fixed code: no what(), no text, no other string", () => {
    expect(all).not.toMatch(/\bwhat\s*\(/);
    // Every throw of ours names a code constant.
    const throws = module_.match(/throw\s+[^;]*;/g) ?? [];
    expect(throws.length).toBeGreaterThan(0);
    for (const statement of throws) {
      expect(statement).toMatch(/^throw Fail\{ERR_\w+\};$/);
    }
    // The only reject call passes the code.
    expect(matches(module_, /->reject\(([^;]*)\);/g)).toEqual([
      "std::string(code)",
    ]);
    // `code` is only ever a code constant.
    expect(matches(module_, /code = ([^;]*);/g).sort()).toEqual(
      ["ERR_FAILED", "ERR_FAILED", "fail.code"].sort(),
    );
  });

  it("wraps every entry point in one try with a catch (...) and the lock", () => {
    const runBody = module_.slice(module_.indexOf("void run("));
    expect(runBody).toMatch(/std::lock_guard<std::mutex>/);
    expect(runBody).toMatch(/catch \(\.\.\.\)/);
    // Each method hands its work to run(), and does nothing else.
    expect(matches(module_, /\brun<[\w:]+>\(promise,/g)).toHaveLength(
      KEYSTORE_METHODS.length,
    );
    // Arguments and base64 are decoded inside the work (so inside the try), never in the method body.
    expect(module_).not.toMatch(
      /Promise StationBreakKeystore::\w+\([^)]*\)\s*\{[^}]*b64decode/,
    );
  });

  it("refuses a software keystore on every getter call", () => {
    expect(module_).toMatch(/constexpr bool ACCEPT_SOFTWARE_KEYSTORE = false;/);
    // The level is checked in openKeystore(), the one place the getter is called; seal, open and deleteKey go
    // through requireKeystore(), which refuses what accepted() refuses.
    expect(matches(module_, /getMostSecurePrivateKeystore\(/g)).toHaveLength(1);
    expect(module_).toMatch(
      /Opened requireKeystore\(\)[^}]*!accepted\(opened\.level\)\) throw Fail\{ERR_UNAVAILABLE\}/s,
    );
    for (const call of ["doSeal", "doOpen", "doDeleteKey"]) {
      const body = module_.slice(module_.indexOf(`${call}(`));
      expect(body.slice(0, body.indexOf("\n}\n"))).toContain(
        "requireKeystore()",
      );
    }
  });

  it("refuses a key that cannot state its exportability or purposes, and an empty AAD", () => {
    // Both interfaces must answer: a missing one is `failed`, not skipped.
    expect(module_).toMatch(
      /TryQueryInterface<cr::IKeyWithExportability>\(\);\s*if \(!exportability\) throw Fail\{ERR_FAILED\};/,
    );
    expect(module_).toMatch(
      /TryQueryInterface<cr::IKeyWithPurpose>\(\);\s*if \(!purposes\) throw Fail\{ERR_FAILED\};/,
    );
    expect(
      matches(module_, /(aad\.empty\(\)\) throw Fail\{ERR_FAILED\})/g),
    ).toHaveLength(2);
  });

  it("uses only the pinned getter", () => {
    for (const other of [
      "getPrivateKeystore",
      "getFastestPrivateKeystore",
      "getNamedKeystore",
    ]) {
      expect(all).not.toContain(other);
    }
  });

  it("takes a fresh IV from ICrypto.getRandom(12) for every seal, and never from anywhere else", () => {
    expect(module_).toMatch(/constexpr size_t IV_BYTES = 12;/);
    expect(matches(module_, /(getRandom\([^;]*);/g)).toEqual([
      "getRandom(int32_t(IV_BYTES))",
    ]);
    expect(module_).not.toMatch(/urandom|\brand\s*\(|mt19937|random_device/);
    // freshIv() is called by seal only, once, and no IV is kept in a static or a member.
    expect(matches(module_, /\bfreshIv\(/g)).toHaveLength(2); // the definition and the one call
    expect(module_).not.toMatch(/\bstatic\b[^;(]*\b[iI]v\b/);
    expect(module_).not.toMatch(/\bthread_local\b/);
  });

  it("creates one AES-256-GCM key, non-exportable, under a fixed alias", () => {
    expect(module_).toMatch(/KEY_ALIAS = "tv\.stationbreak\.session\.v1";/);
    expect(module_).toMatch(/builder->exportable\(false\);/);
    expect(module_).toMatch(/builder->bits\(256\);/);
    expect(module_).toMatch(/ks::BlockMode::GCM/);
    expect(module_).toMatch(/ISymmetricAlgorithm::AES256/);
    expect(module_).not.toMatch(/exportable\(true\)/);
  });
});
