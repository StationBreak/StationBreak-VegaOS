import { loadVectorFile } from "../../testing/vectors";
import { failuresOf, tilingFailures, type J } from "../../testing/dayCases";

function cases(file: string): J[] {
  return loadVectorFile<{ cases: J[] }>(file).cases;
}

describe.each([
  ["lineup.json", 130],
  ["lineup-v2.json", 41],
  ["lineup-v3.json", 32],
])("whole days: %s", (file, count) => {
  test("has every case", () => {
    expect(cases(file).length).toBe(count);
  });

  test("every case agrees with the reference", () => {
    const failures = cases(file).flatMap((c) => failuresOf(c));
    expect(failures).toEqual([]);
  });

  test("every day tiles its epoch", () => {
    expect(tilingFailures(cases(file))).toEqual([]);
  });
});
