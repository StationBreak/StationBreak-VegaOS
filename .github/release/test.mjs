// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
// Checks the release rules in release.config.cjs with the real analyzer: every commit releases, and `!`, `feat` and the
// rest map to MAJOR (MINOR while there is no 1.0.0 tag), MINOR and PATCH.
import assert from 'node:assert/strict';
import { analyzeCommits } from '@semantic-release/commit-analyzer';

import { execSync } from 'node:child_process';
import settings from './release.config.cjs';

const breaking = execSync('git tag', { encoding: 'utf8' }).split('\n').some((tag) => /^v[1-9]\d*\.\d+\.\d+$/.test(tag)) ? 'major' : 'minor';
const { plugins } = settings;
const [, config] = plugins.find(([name]) => name === '@semantic-release/commit-analyzer');
const release = (...messages) =>
  analyzeCommits(config, {
    commits: messages.map((message, i) => ({ hash: String(i), message })),
    cwd: import.meta.dirname,
    logger: { log() {} },
  });

assert.equal(await release('fix: a'), 'patch');
assert.equal(await release('docs: a/b.md (#1)'), 'patch');
assert.equal(await release('chore(deps): update x/y to v2'), 'patch');
assert.equal(await release('not a conventional subject'), 'patch');
assert.equal(await release('chore: tidy scripts/.env.example'), 'patch');
assert.equal(await release('fix: a', 'feat(ui): b', 'docs: c'), 'minor');
assert.equal(await release('feat!: a'), breaking);
assert.equal(await release('refactor(core)!: a'), breaking);
assert.equal(await release('fix: a\n\nBREAKING CHANGE: b'), breaking);
assert.equal(await release('fix: a\n\nbreaking change in prose'), 'patch');
assert.equal(await release(), null);
console.log('release rules: ok');
