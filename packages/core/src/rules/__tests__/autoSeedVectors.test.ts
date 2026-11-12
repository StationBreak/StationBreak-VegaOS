// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { fnv1a64 } from "../../primitives/fnv1a64";
import { autoSeed, autoSeedBytes } from "../../primitives/seeds";
import { loadVectorFile } from "../../testing/vectors";

// Ported from AutoSeedVectorsTest.kt. The automatic-channel seed against `docs/rules-format/vectors/auto-seed.json`
// (computed by an independent reference): `splitmix64(fnv1a64(server ID, 0x00, kind, 0x00, key))`, on every target.
// Kotlin's `AutoSeed.derive` throws for an input it rejects; the TypeScript `autoSeed` returns `null`.

interface U64 {
  dec: string;
}
interface Row {
  kind: string;
  serverId: string;
  key: string;
  bytesHex: string;
  fnv1a64: U64;
  seed: U64;
}
interface Invalid {
  kind: string;
  serverId: string;
  key: string;
  why: string;
}

const file = loadVectorFile<{ vectors: Row[]; invalid: Invalid[] }>(
  "auto-seed.json",
);
const rows = file.vectors;
const highBit = 1n << 63n;
const KINDS = ["library", "genre", "collection", "recipe"];

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

const nonAsciiGenre = (row: Row): boolean =>
  row.kind === "genre" &&
  [...row.key].some((c) => (c.codePointAt(0) as number) > 127);

describe("AutoSeedVectors", () => {
  it("everyVectorDerivesTheSameBytesHashAndSeed", () => {
    expect(rows.length).toBeGreaterThanOrEqual(10);
    for (const row of rows) {
      const context = `${row.kind} ${row.key}`;
      const bytes = autoSeedBytes(row.serverId, row.kind, row.key);
      expect([`bytes of ${context}`, bytes && Array.from(bytes)]).toEqual([
        `bytes of ${context}`,
        Array.from(hexToBytes(row.bytesHex)),
      ]);
      expect([`hash of ${context}`, fnv1a64(bytes as Uint8Array)]).toEqual([
        `hash of ${context}`,
        BigInt(row.fnv1a64.dec),
      ]);
      expect([context, autoSeed(row.serverId, row.kind, row.key)]).toEqual([
        context,
        BigInt(row.seed.dec),
      ]);
    }
  });

  it("theFileHasALibraryACollectionARecipeANonAsciiGenreAndAHighBitSeed", () => {
    expect(new Set(rows.map((it) => it.kind))).toEqual(new Set(KINDS));
    expect(rows.some(nonAsciiGenre)).toBe(true);
    const nonAscii = rows.filter(nonAsciiGenre);
    expect(nonAscii.some((it) => BigInt(it.seed.dec) >= highBit)).toBe(true);
    expect(rows.some((it) => BigInt(it.seed.dec) < highBit)).toBe(true);
  });

  it("aGenreIsNotCaseFoldedOrNormalised", () => {
    const genres = rows.filter((it) => it.kind === "genre");
    const animes = genres.filter((it) =>
      it.key.toLowerCase().startsWith("anim"),
    );
    expect(animes.length).toBeGreaterThanOrEqual(4);
    const seeds = animes.map((it) => BigInt(it.seed.dec));
    // Animé, animé and the decomposed form differ.
    expect(new Set(seeds).size).toBe(seeds.length);
  });

  it("theKindAndTheServerChangeTheSeed", () => {
    const server = "11111111111111111111111111111111";
    const id = "22222222222222222222222222222222";
    const a = autoSeed(server, "library", id);
    expect(a).not.toBe(autoSeed(server, "collection", id));
    expect(a).not.toBe(
      autoSeed("00000000000000000000000000000002", "library", id),
    );
  });

  it("aNonCanonicalServerIdOrKeyIsRejected", () => {
    const invalid = file.invalid;
    expect(invalid.length).toBeGreaterThanOrEqual(6);
    for (const row of invalid) {
      // An unknown or upper-case kind cannot even be named.
      if (!KINDS.includes(row.kind)) continue;
      expect([row.why, autoSeed(row.serverId, row.kind, row.key)]).toEqual([
        row.why,
        null,
      ]);
    }
    // The file has an unknown kind.
    expect(invalid.some((it) => !KINDS.includes(it.kind))).toBe(true);
  });

  it("aGenreWithAnUnpairedSurrogateIsRejectedNotSilentlyChanged", () => {
    expect(autoSeed("1".repeat(32), "genre", "Bad\uD800")).toBeNull();
    expect(autoSeed("1".repeat(32), "genre", "\uDC00Bad")).toBeNull();
  });

  it("theSeedIsAValidCanonicalDecimalString", () => {
    for (const row of rows) {
      expect(String(autoSeed(row.serverId, row.kind, row.key))).toBe(
        row.seed.dec,
      );
    }
  });
});
