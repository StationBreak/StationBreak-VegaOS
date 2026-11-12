import { epochSeed, parseSeed, autoSeed, GAMMA } from "../seeds";
import { fnv1a64 } from "../fnv1a64";
import { loadVectorFile } from "../../testing/vectors";

// Epoch seed test data
interface EpochSeedCase {
  seed: { dec: string };
  n: string;
  nUnsigned: { dec: string };
  state: { dec: string };
  seed_n: { dec: string };
}

// Auto seed test data
interface AutoSeedCase {
  kind: string;
  serverId: string;
  key: string;
  bytesHex: string;
  fnv1a64: { dec: string };
  seed: { dec: string };
}

// Invalid auto seed test data
interface InvalidAutoSeedCase {
  kind: string;
  serverId: string;
  key: string;
  why: string;
}

const epochSeedFile = loadVectorFile<{ vectors: EpochSeedCase[] }>(
  "epoch-seed.json",
);
const autoSeedFile = loadVectorFile<{
  vectors: AutoSeedCase[];
  invalid: InvalidAutoSeedCase[];
}>("auto-seed.json");

describe("seeds", () => {
  test("epoch seed vectors", () => {
    const failures: string[] = [];

    epochSeedFile.vectors.forEach((testCase, i) => {
      const seed = BigInt(testCase.seed.dec);
      const n = BigInt(testCase.n);
      // n is signed; read as unsigned (two's complement) before the multiply
      const nU = BigInt.asUintN(64, n);
      if (nU.toString() !== testCase.nUnsigned.dec) {
        failures.push(
          `epoch seed case ${i}: n=${testCase.n}, expected nUnsigned=${testCase.nUnsigned.dec}, got=${nU}`,
        );
      }
      const state = BigInt.asUintN(64, seed + nU * GAMMA);
      if (state.toString() !== testCase.state.dec) {
        failures.push(
          `epoch seed case ${i}: seed=${testCase.seed.dec}, n=${testCase.n}, expected state=${testCase.state.dec}, got=${state}`,
        );
      }
      const actualSeedN = epochSeed(seed, n);
      if (actualSeedN.toString() !== testCase.seed_n.dec) {
        failures.push(
          `epoch seed case ${i}: seed=${testCase.seed.dec}, n=${testCase.n}, expected seed_n=${testCase.seed_n.dec}, got=${actualSeedN}`,
        );
      }
    });

    expect(failures).toEqual([]);
  });

  test("auto seed vectors", () => {
    const failures: string[] = [];

    autoSeedFile.vectors.forEach((testCase, i) => {
      const result = autoSeed(testCase.serverId, testCase.kind, testCase.key);
      const expectedSeed = BigInt(testCase.seed.dec);

      if (result !== expectedSeed) {
        failures.push(
          `auto seed case ${i}: serverId=${testCase.serverId}, kind=${testCase.kind}, key=${testCase.key}, expected=${testCase.seed.dec}, got=${result}`,
        );
      }

      // Test bytes match
      const encoder = new TextEncoder();
      const parts: Uint8Array[] = [];

      parts.push(encoder.encode(testCase.serverId));
      parts.push(new Uint8Array([0x00]));
      parts.push(encoder.encode(testCase.kind));
      parts.push(new Uint8Array([0x00]));

      if (testCase.kind === "library" || testCase.kind === "collection") {
        parts.push(encoder.encode(testCase.key));
      } else {
        parts.push(encoder.encode(testCase.key));
      }

      const totalLength = parts.reduce((sum, part) => sum + part.length, 0);
      const bytes = new Uint8Array(totalLength);
      let offset = 0;
      for (const part of parts) {
        bytes.set(part, offset);
        offset += part.length;
      }

      const fnvResult = fnv1a64(bytes);
      const expectedFnv = BigInt(testCase.fnv1a64.dec);

      if (fnvResult !== expectedFnv) {
        failures.push(
          `auto seed fnv1a64 case ${i}: expected=${testCase.fnv1a64.dec}, got=${fnvResult}`,
        );
      }
    });

    expect(failures).toEqual([]);
  });

  test("auto seed invalid cases", () => {
    const failures: string[] = [];

    autoSeedFile.invalid.forEach((testCase, i) => {
      const result = autoSeed(testCase.serverId, testCase.kind, testCase.key);

      if (result !== null) {
        failures.push(
          `invalid auto seed case ${i}: serverId=${testCase.serverId}, kind=${testCase.kind}, key=${testCase.key}, expected=null, got=${result}`,
        );
      }
    });

    expect(failures).toEqual([]);
  });

  test("parse seed function", () => {
    const failures: string[] = [];

    // Valid cases
    const validCases = ["0", "7", "18446744073709551615"];
    for (const seedStr of validCases) {
      const result = parseSeed(seedStr);
      if (result === null) {
        failures.push(
          `parseSeed('${seedStr}') should return a value, got null`,
        );
      }
    }

    // Invalid cases
    const invalidCases = [
      "007",
      "-1",
      "",
      "abc",
      "18446744073709551616",
      " 1",
      "1 ",
    ];
    for (const seedStr of invalidCases) {
      const result = parseSeed(seedStr);
      if (result !== null) {
        failures.push(
          `parseSeed('${seedStr}') should return null, got ${result}`,
        );
      }
    }

    expect(failures).toEqual([]);
  });
});

describe("parseSeed bounds its work", () => {
  test("a huge digit string is refused at once", () => {
    // Refused on length before any conversion: BigInt is never called. (A wall-clock limit was flaky under parallel
    // runs and could not tell the difference anyway: converting 262,000 digits takes about 14 ms on a desktop.)
    const bigIntSpy = jest.spyOn(globalThis, "BigInt");
    try {
      expect(parseSeed("9".repeat(262000))).toBeNull();
      expect(bigIntSpy).not.toHaveBeenCalled();
    } finally {
      bigIntSpy.mockRestore();
    }
    expect(parseSeed("18446744073709551615")).toBe(18446744073709551615n);
    expect(parseSeed("18446744073709551616")).toBeNull();
  });
});
