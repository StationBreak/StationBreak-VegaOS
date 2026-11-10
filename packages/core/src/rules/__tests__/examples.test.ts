import * as fs from "fs";
import * as path from "path";
import { readRulesBytes, type RulesResult } from "../reader";
import { EXAMPLE_RESULTS } from "../../testing/exampleResults";

const examples = path.resolve(
  __dirname,
  "../../../../../../stationbreaktv/docs/rules-format/examples",
);

function filesIn(sub: string): string[] {
  const dir = path.join(examples, sub);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => (sub === "" ? f : `${sub}/${f}`));
}

function describeResult(r: RulesResult): string {
  switch (r.kind) {
    case "ok":
      return "ok";
    case "invalid":
      return `invalid|${r.reason}`;
    case "unsupported":
      return `unsupported|${r.reason}|${r.rules === null ? "norules" : "rules"}`;
    case "updateRequired":
      return `update|${r.version}`;
  }
}

const ALL = ["", "invalid", "v2", "v2/invalid", "v3"].flatMap(filesIn);

describe("published example files", () => {
  test("every example file has a known expected result", () => {
    expect(ALL.length).toBeGreaterThan(0);
    const unlisted = ALL.filter((f) => !(f in EXAMPLE_RESULTS));
    const stale = Object.keys(EXAMPLE_RESULTS).filter((f) => !ALL.includes(f));
    expect({ unlisted, stale }).toEqual({ unlisted: [], stale: [] });
  });

  test("each file reads as the reference reader reads it", () => {
    const failures: string[] = [];
    for (const f of ALL) {
      const bytes = new Uint8Array(fs.readFileSync(path.join(examples, f)));
      const got = describeResult(readRulesBytes(bytes));
      if (got !== EXAMPLE_RESULTS[f]) {
        failures.push(`${f}: expected ${EXAMPLE_RESULTS[f]}, got ${got}`);
      }
    }
    expect(failures).toEqual([]);
  });
});
