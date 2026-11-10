// Headless run under Node: node spike/64bit/run.ts
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runChecks } from "./checks.ts";

const root = resolve(import.meta.dirname, "..", "..");
const vectorDir = resolve(
  root,
  "..",
  "stationbreaktv",
  "docs",
  "rules-format",
  "vectors",
);
const load = (name: string) =>
  JSON.parse(readFileSync(resolve(vectorDir, name), "utf-8"));

const { lines, failed } = runChecks(
  load("splitmix64.json"),
  load("fnv1a64.json"),
  () => performance.now(),
);
for (const line of lines) console.log(line);
process.exit(failed ? 1 : 0);
