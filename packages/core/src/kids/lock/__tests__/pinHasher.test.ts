// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import * as fs from "fs";
import * as path from "path";
import { PinHasher } from "../pinHasher";
import { FakePbkdf } from "../../../testing/kidsLockFakes";

// The hasher over the PBKDF2 port (the Fire's PinHasher tests): the digest choice (MUST 9), the lengths, the salts, the failures.

describe("the PIN hasher", () => {
  it("hashes with sha1 when the platform lists it, and records the digest, the rounds, a 16-byte salt and a 20-byte key", async () => {
    const port = new FakePbkdf();
    const made = await new PinHasher(port).hash("2468");
    expect(made.alg).toBe("sha1");
    expect([made.iterations, made.salt.length, made.hash.length]).toEqual([
      10_000, 16, 20,
    ]);
    expect(port.derives).toEqual([
      { alg: "sha1", pin: "2468", iterations: 10_000 },
    ]);
  });
  it("falls back to sha256 when sha1 is not listed, and says so (MUST 9)", async () => {
    const port = new FakePbkdf();
    port.algs = ["sha256"];
    expect((await new PinHasher(port).hash("2468")).alg).toBe("sha256");
  });
  it("has no hash at all when the platform lists neither digest", async () => {
    const port = new FakePbkdf();
    port.algs = [];
    await expect(new PinHasher(port).hash("2468")).rejects.toThrow();
    expect(port.derives).toEqual([]);
  });
  it("checks a PIN with the digest, salt and rounds of the stored hash, and not another PIN", async () => {
    const port = new FakePbkdf();
    const hasher = new PinHasher(port);
    const made = await hasher.hash("2468");
    expect(await hasher.matches("2468", made)).toBe(true);
    expect(await hasher.matches("2469", made)).toBe(false);
    port.algs = ["sha256"];
    const other = await hasher.hash("2468");
    expect(other.alg).toBe("sha256");
    port.derives.length = 0;
    expect(await hasher.matches("2468", made)).toBe(true);
    expect(port.derives[0]?.alg).toBe("sha1");
    expect(await hasher.matches("2468", other)).toBe(true);
    expect(port.derives[1]?.alg).toBe("sha256");
  });
  it("gives a new salt, so another hash, for every PIN made", async () => {
    const hasher = new PinHasher(new FakePbkdf());
    const a = await hasher.hash("2468");
    const b = await hasher.hash("2468");
    expect(a.salt).not.toEqual(b.salt);
    expect(a.hash).not.toEqual(b.hash);
  });
  it("is a mismatch, never a throw, for a PIN that is not four digits, and runs no hash for it", async () => {
    const port = new FakePbkdf();
    const hasher = new PinHasher(port);
    const made = await hasher.hash("2468");
    port.derives.length = 0;
    for (const bad of ["", "246", "24680", "24a8", "2468\n"])
      expect(await hasher.matches(bad, made)).toBe(false);
    expect(port.derives).toEqual([]);
    await expect(hasher.hash("24680")).rejects.toThrow();
  });
  it("a different length from the platform is a mismatch, or no hash", async () => {
    const port = new FakePbkdf();
    const hasher = new PinHasher(port);
    const made = await hasher.hash("2468");
    port.deriveLength = 19;
    expect(await hasher.matches("2468", made)).toBe(false);
    await expect(hasher.hash("2468")).rejects.toThrow();
    port.deriveLength = null;
    port.saltLength = 15;
    await expect(hasher.hash("2468")).rejects.toThrow();
  });
  it("makes no hash with no secure random, and no source in the lock code reaches for Math.random", async () => {
    const port = new FakePbkdf();
    port.failRandom = true;
    await expect(new PinHasher(port).hash("2468")).rejects.toThrow("no random");
    const dir = path.join(__dirname, "..");
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".ts"))) {
      const code = fs
        .readFileSync(path.join(dir, file), "utf8")
        .replace(/\/\/.*$/gm, "")
        .replace(/\/\*[\s\S]*?\*\//g, "");
      expect(code).not.toMatch(
        /Math\.random|getRandomValues|Date\.now|performance\.now|console\./,
      );
    }
  });
  it("passes a failing platform through as a rejection", async () => {
    const port = new FakePbkdf();
    const hasher = new PinHasher(port);
    const made = await hasher.hash("2468");
    port.failDerive = true;
    await expect(hasher.matches("2468", made)).rejects.toThrow();
    await expect(hasher.hash("2468")).rejects.toThrow();
  });
});
