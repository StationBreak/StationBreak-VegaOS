// Pure checks: no node imports, so the same code runs under Node and on the device.
import { fnv1a64 } from "./fnv1a64.ts";
import { splitmix64 } from "./splitmix64.ts";
import { splitmix64Halves } from "./splitmix64Halves.ts";

interface Word {
  dec: string;
  hex: string;
  hi: string;
  lo: string;
}
export interface SplitmixVectors {
  vectors: Array<{ input: Word; output: Word }>;
  chain: { start: Word; outputs: Word[] };
}
export interface FnvVectors {
  vectors: Array<{ name: string; bytesHex: string; output: Word }>;
}
export interface CheckResult {
  lines: string[];
  failed: boolean;
}

const hex8 = (n: number) => n.toString(16).padStart(8, "0");

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function runChecks(
  splitmix: SplitmixVectors,
  fnv: FnvVectors,
  now: () => number,
): CheckResult {
  const lines: string[] = [];
  let failed = false;
  const report = (name: string, passed: number, total: number) => {
    if (passed !== total) failed = true;
    lines.push(
      `${name}: ${passed}/${total} ${passed === total ? "ok" : "FAILED"}`,
    );
  };

  // splitmix64, bigint
  let ok = 0;
  for (const v of splitmix.vectors) {
    if (splitmix64(BigInt(v.input.dec)).toString() === v.output.dec) ok++;
  }
  report("splitmix64 bigint vectors", ok, splitmix.vectors.length);

  // splitmix64, halves
  ok = 0;
  for (const v of splitmix.vectors) {
    const [hi, lo] = splitmix64Halves(
      parseInt(v.input.hi, 16),
      parseInt(v.input.lo, 16),
    );
    if (hex8(hi) === v.output.hi && hex8(lo) === v.output.lo) ok++;
  }
  report("splitmix64 halves vectors", ok, splitmix.vectors.length);

  // splitmix64 chain: out[k+1] = splitmix64(out[k]), starting from `start`
  ok = 0;
  let cur = BigInt(splitmix.chain.start.dec);
  for (const expected of splitmix.chain.outputs) {
    cur = splitmix64(cur);
    if (cur.toString() === expected.dec) ok++;
  }
  report("splitmix64 chain", ok, splitmix.chain.outputs.length);

  // fnv1a64
  ok = 0;
  for (const v of fnv.vectors) {
    if (fnv1a64(hexToBytes(v.bytesHex)).toString() === v.output.dec) ok++;
  }
  report("fnv1a64 vectors", ok, fnv.vectors.length);

  // Time 100,000 splitmix64 calls, both ways. The result is kept so the loop cannot be removed.
  const calls = 100_000;
  let big = 12345n;
  let t = now();
  for (let i = 0; i < calls; i++) big = splitmix64(big);
  const bigMs = now() - t;
  let hi = 0;
  let lo = 12345;
  t = now();
  for (let i = 0; i < calls; i++) [hi, lo] = splitmix64Halves(hi, lo);
  const halvesMs = now() - t;
  lines.push(`splitmix64 x100000 bigint: ${bigMs.toFixed(1)} ms (last ${big})`);
  lines.push(
    `splitmix64 x100000 halves: ${halvesMs.toFixed(1)} ms (last ${hex8(hi)}${hex8(lo)})`,
  );
  lines.push(`bigint / halves: ${(bigMs / halvesMs).toFixed(2)}x (limit 5x)`);

  // Sort 10,000 synthetic items by a 64-bit key (unsigned, ascending)
  const items: Array<{ id: number; key: bigint }> = [];
  for (let i = 0; i < 10_000; i++)
    items.push({ id: i, key: splitmix64(BigInt(i)) });
  t = now();
  items.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  lines.push(
    `sort 10000 items by 64-bit key: ${(now() - t).toFixed(1)} ms (flag if over ~3000 ms)`,
  );

  return { lines, failed };
}
