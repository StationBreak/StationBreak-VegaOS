// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
// Checks the release rules in release.config.cjs with the real analyzer: every commit releases, and `!`, `feat` and the
// rest map to MAJOR (MINOR while there is no 1.0.0 tag), MINOR and PATCH.
import assert from 'node:assert/strict';
import { analyzeCommits } from '@semantic-release/commit-analyzer';

import settings from './release.config.cjs';
import rules from './rules.cjs';

const { plugins } = settings;
const [, config] = plugins.find(([name]) => name === '@semantic-release/commit-analyzer');
const releaseWith = (tags, ...messages) =>
  analyzeCommits({ ...config, releaseRules: rules(tags) }, {
    commits: messages.map((message, i) => ({ hash: String(i), message })),
    cwd: import.meta.dirname,
    logger: { log() {} },
  });

const release = (...messages) => releaseWith(['v0.1.0'], ...messages);

assert.equal(await release('fix: a'), 'patch');
assert.equal(await release('docs: a/b.md (#1)'), 'patch');
assert.equal(await release('chore(deps): update x/y to v2'), 'patch');
assert.equal(await release('not a conventional subject'), 'patch');
assert.equal(await release('chore: tidy scripts/.env.example'), 'patch');
assert.equal(await release('fix: a', 'feat(ui): b', 'docs: c'), 'minor');
assert.equal(await release('feat!: a'), 'minor');
assert.equal(await release('refactor(core)!: a'), 'minor');
assert.equal(await release('fix: a\n\nBREAKING CHANGE: b'), 'minor');
assert.equal(await release('fix: a\n\nbreaking change in prose'), 'patch');
assert.equal(await release('fix: a\n\nBREAKING-CHANGE:\nb'), 'minor');
assert.equal(await release(), null);
// From 1.0.0 on, breaking is MAJOR. A pre-release tag does not count.
assert.equal(await releaseWith(['v1.0.0'], 'feat!: a'), 'major');
assert.equal(await releaseWith(['v1.0.0-rc.1'], 'feat!: a'), 'minor');
console.log('release rules: ok');
