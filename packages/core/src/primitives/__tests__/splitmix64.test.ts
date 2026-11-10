import { splitmix64 } from "../splitmix64";
import { loadVectorFile } from "../../testing/vectors";

interface Word {
  dec: string;
}
const file = loadVectorFile<{
  vectors: { input: Word; output: Word }[];
  chain: { start: Word; outputs: Word[] };
}>("splitmix64.json");

describe("splitmix64", () => {
  test("every vector case", () => {
    const failures: string[] = [];
    file.vectors.forEach((c, i) => {
      const actual = splitmix64(BigInt(c.input.dec)).toString();
      if (actual !== c.output.dec) {
        failures.push(
          `case ${i}: input ${c.input.dec}, expected ${c.output.dec}, got ${actual}`,
        );
      }
    });
    expect(failures).toEqual([]);
  });

  test("the chain: out[k+1] = splitmix64(out[k])", () => {
    const failures: string[] = [];
    let current = BigInt(file.chain.start.dec);
    file.chain.outputs.forEach((o, k) => {
      const input = current;
      current = splitmix64(current);
      if (current.toString() !== o.dec) {
        failures.push(
          `step ${k}: input ${input}, expected ${o.dec}, got ${current}`,
        );
      }
      current = BigInt(o.dec); // keep later steps independent of an earlier failure
    });
    expect(failures).toEqual([]);
  });
});
