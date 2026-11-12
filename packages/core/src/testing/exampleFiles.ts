// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import * as fs from "fs";
import * as path from "path";

// The Kotlin `ExampleFiles` holds copies of `docs/rules-format/examples/` that `ExampleFilesInSyncTest` keeps equal to
// the files. Here the files themselves are read, so there is nothing to drift. Each map is file name to text, in name
// order; `valid` is the top folder, `invalid` the `invalid` folder, `validV2` and `invalidV2` the `v2` folder and its `invalid` folder, and `validV3` the `v3`
// folder.

const EXAMPLES = path.resolve(
  __dirname,
  "../../../../../stationbreaktv/docs/rules-format/examples",
);

function textsIn(sub: string): ReadonlyMap<string, string> {
  const dir = path.join(EXAMPLES, sub);
  const names = fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .sort();
  return new Map(
    names.map((name): [string, string] => [
      name,
      fs.readFileSync(path.join(dir, name), "utf8"),
    ]),
  );
}

export const ExampleFiles = {
  valid: textsIn(""),
  invalid: textsIn("invalid"),
  validV2: textsIn("v2"),
  invalidV2: textsIn("v2/invalid"),
  validV3: textsIn("v3"),
} as const;
