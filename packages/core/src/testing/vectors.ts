import * as fs from "fs";
import * as path from "path";

/**
 * Test helper: reads from disk. Never copy or edit a vector file.
 * The shape differs per file, so the caller names it: loadVectorFile<MyShape>("x.json").
 */
export function loadVectorFile<T = Record<string, unknown>>(name: string): T {
  const repoRoot = path.resolve(__dirname, "../../../..");
  const vectorPath = path.join(
    repoRoot,
    "../stationbreaktv/docs/rules-format/vectors",
    name,
  );
  return JSON.parse(fs.readFileSync(vectorPath, "utf-8")) as T;
}
