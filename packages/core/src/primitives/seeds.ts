import { splitmix64 } from "./splitmix64";
import { fnv1a64 } from "./fnv1a64";
import { strictId } from "./canonicalId";

export const GAMMA = 0x9e3779b97f4a7c15n;

export function epochSeed(seed: bigint, n: bigint): bigint {
  const nU = BigInt.asUintN(64, n); // Two's complement for negative n
  const state = BigInt.asUintN(64, seed + nU * GAMMA);
  return splitmix64(state);
}

export function parseSeed(s: string): bigint | null {
  // 18446744073709551615 has 20 digits: refuse anything longer before converting, so a huge digit string costs nothing.
  if (s.length > 20) {
    return null;
  }
  // Check for valid format: only digits 0-9, no whitespace
  if (!/^[0-9]+$/.test(s)) {
    return null;
  }

  // Check for leading zeros (except for "0")
  if (s.length > 1 && s[0] === "0") {
    return null;
  }

  try {
    const value = BigInt(s);
    // Check range: 0 to 18446744073709551615
    if (value < 0n || value > 18446744073709551615n) {
      return null;
    }

    return value;
  } catch {
    return null;
  }
}

/** The most characters of a recipe key (`AutoSeed.MAX_RECIPE_KEY`). */
const MAX_RECIPE_KEY = 64;

/** True for a recipe key: 1 to 64 characters of `a-z`, `0-9` and `-`. The one rule for the seed and the catalog. */
export function isValidRecipeKey(key: string): boolean {
  return (
    key.length >= 1 && key.length <= MAX_RECIPE_KEY && /^[a-z0-9-]*$/.test(key)
  );
}

export type SeedKind = "library" | "genre" | "collection" | "recipe";

export function autoSeed(
  serverId: string,
  kind: string,
  key: string,
): bigint | null {
  // Validate kind
  if (!["library", "genre", "collection", "recipe"].includes(kind)) {
    return null;
  }

  // Validate serverId
  if (strictId(serverId) === null) {
    return null;
  }

  // Validate key based on kind
  if (kind === "library" || kind === "collection") {
    if (strictId(key) === null) {
      return null;
    }
  } else if (kind === "genre") {
    if (key.length === 0) {
      return null;
    }
  } else if (kind === "recipe") {
    if (!isValidRecipeKey(key)) {
      return null;
    }
  }

  // Build bytes
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];

  // Server ID as ASCII bytes
  parts.push(encoder.encode(serverId));

  // Separator
  parts.push(new Uint8Array([0x00]));

  // Kind as ASCII bytes
  parts.push(encoder.encode(kind));

  // Separator
  parts.push(new Uint8Array([0x00]));

  // Key as bytes
  if (kind === "library" || kind === "collection") {
    parts.push(encoder.encode(key));
  } else {
    // For genre and recipe, use UTF-8 bytes directly
    parts.push(encoder.encode(key));
  }

  // Concatenate all parts
  const totalLength = parts.reduce((sum, part) => sum + part.length, 0);
  const bytes = new Uint8Array(totalLength);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }

  // Calculate hash
  return splitmix64(fnv1a64(bytes));
}
