import { fnv1a64 } from "../fnv1a64";
import { loadVectorFile } from "../../testing/vectors";

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

describe("fnv1a64", () => {
  test("every vector case", () => {
    const file = loadVectorFile<{
      vectors: { name: string; bytesHex: string; output: { dec: string } }[];
    }>("fnv1a64.json");
    const failures: string[] = [];
    file.vectors.forEach((c, i) => {
      const actual = fnv1a64(hexToBytes(c.bytesHex)).toString();
      if (actual !== c.output.dec) {
        failures.push(
          `case ${i} (${c.name}): bytes ${c.bytesHex}, expected ${c.output.dec}, got ${actual}`,
        );
      }
    });
    expect(failures).toEqual([]);
  });
});
