import { normaliseId, strictId } from "../canonicalId";
import { loadVectorFile } from "../../testing/vectors";

interface Case {
  input: string;
  normalised: string | null;
  strict: string | null;
}

const cases = loadVectorFile<{ vectors: Case[] }>("canonical-id.json").vectors;

describe("canonical item IDs", () => {
  test("normalised: what a client does with a server ID", () => {
    const failures: string[] = [];
    cases.forEach((c, i) => {
      const actual = normaliseId(c.input);
      if (actual !== c.normalised) {
        failures.push(
          `case ${i}: input ${JSON.stringify(c.input)}, expected ${JSON.stringify(c.normalised)}, got ${JSON.stringify(actual)}`,
        );
      }
    });
    expect(failures).toEqual([]);
  });

  test("strict: what a rules-file reader accepts", () => {
    const failures: string[] = [];
    cases.forEach((c, i) => {
      const actual = strictId(c.input);
      if (actual !== c.strict) {
        failures.push(
          `case ${i}: input ${JSON.stringify(c.input)}, expected ${JSON.stringify(c.strict)}, got ${JSON.stringify(actual)}`,
        );
      }
    });
    expect(failures).toEqual([]);
  });
});
