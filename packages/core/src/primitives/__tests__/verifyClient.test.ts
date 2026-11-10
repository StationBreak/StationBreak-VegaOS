// "Verify your client" items 2, 3, 4, 5, 6, 11 and 12 from rules-format.md, as named tests.
// (Item 4's JSON-number case belongs to the rules-file reader, issue #4.)
import { splitmix64 } from "../splitmix64";
import { fnv1a64 } from "../fnv1a64";
import { normaliseId, strictId } from "../canonicalId";
import { epochOf } from "../epochs";
import { GAMMA, autoSeed, epochSeed, parseSeed } from "../seeds";

const hex = (v: bigint) => `0x${v.toString(16).padStart(16, "0")}`;
const ascii = (s: string) => new TextEncoder().encode(s);
const SERVER = "11111111111111111111111111111111";

describe("verify your client", () => {
  test("2. splitmix64", () => {
    expect(hex(splitmix64(0n))).toBe("0xe220a8397b1dcdaf");
    expect(hex(splitmix64(0xe220a8397b1dcdafn))).toBe("0xa706dd2f4d197e6f");
  });

  test("3. fnv1a64", () => {
    expect(hex(fnv1a64(new Uint8Array([])))).toBe("0xcbf29ce484222325");
    expect(hex(fnv1a64(ascii("a")))).toBe("0xaf63dc4c8601ec8c");
  });

  test("4. seeds: accepted and rejected strings", () => {
    expect(parseSeed("0")).toBe(0n);
    expect(parseSeed("18446744073709551615")).toBe(18446744073709551615n);
    for (const bad of ["007", "-1", "", "18446744073709551616"]) {
      expect(parseSeed(bad)).toBeNull();
    }
  });

  test("5. item IDs: normalise from the server, reject in a rules file", () => {
    expect(normaliseId("{AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA}")).toBe(
      "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    );
    expect(strictId("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA")).toBeNull();
  });

  test("6. epochs: UTC-5, start 06:00, 24 h", () => {
    const d = { utcOffsetMinutes: -300, start: "06:00", epochHours: 24 };
    expect(epochOf(0n, d)).toEqual({ n: -1n, epochStart: -46800000n });
    expect(epochOf(46800000n, d)).toEqual({ n: 0n, epochStart: 39600000n });
  });

  test("11. automatic seed", () => {
    const library = "22222222222222222222222222222222";
    const libraryBytes = ascii(`${SERVER}\0library\0${library}`);
    expect(hex(fnv1a64(libraryBytes))).toBe("0xd22a74589ce8af26");
    expect(autoSeed(SERVER, "library", library)?.toString()).toBe(
      "16427903836559823302",
    );
    expect(autoSeed(SERVER, "genre", "Animé")?.toString()).toBe(
      "182484535837226886",
    );
  });

  test("12. per-epoch seed", () => {
    // seed "0", n = -1: the sum is 0x61C8864680B583EB and seed_n is 0
    expect(hex(BigInt.asUintN(64, 0n + BigInt.asUintN(64, -1n) * GAMMA))).toBe(
      "0x61c8864680b583eb",
    );
    expect(epochSeed(0n, -1n)).toBe(0n);
    // seed "1", n = -1: the sum is 0x61C8864680B583EC and seed_n is 0x5692161D100B05E5
    expect(hex(BigInt.asUintN(64, 1n + BigInt.asUintN(64, -1n) * GAMMA))).toBe(
      "0x61c8864680b583ec",
    );
    expect(hex(epochSeed(1n, -1n))).toBe("0x5692161d100b05e5");
  });
});
