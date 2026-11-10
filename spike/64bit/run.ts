import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { performance } from 'perf_hooks';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Resolve paths to vector files
const vectorDir = resolve(__dirname, '../../', '../stationbreaktv/docs/rules-format/vectors');
const splitmixPath = resolve(vectorDir, 'splitmix64.json');
const fnvPath = resolve(vectorDir, 'fnv1a64.json');

// Load vector files
const splitmixVectors = require(splitmixPath);
const fnvVectors = require(fnPath);

// Run checks
const { runChecks } = require('./checks');

const results = runChecks(splitmixVectors, fnvVectors, () => performance.now());

let failed = false;
for (const result of results) {
  console.log(result);
  if (result.includes('vectors:') && !result.includes('passed')) {
    failed = true;
  }
}

if (failed) {
  process.exit(1);
}
