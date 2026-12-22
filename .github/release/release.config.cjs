// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
//
// semantic-release's settings (semantic-release.yml). Kept under .github, so a change to it needs the owner.

const tags = require('node:child_process').execSync('git tag', { encoding: 'utf8' }).split('\n');

const preset = 'conventionalcommits';
// The footer as scripts/release-common.sh reads it: upper case, with a colon. The parser's default also takes prose
// that starts "breaking change", which would publish a MAJOR release by accident.
const parserOpts = { notesPattern: (keywords) => new RegExp(`^(${keywords}):\\s*(.*)`) };

module.exports = {
  branches: ['main'],
  tagFormat: 'v${version}',
  plugins: [
    [
      '@semantic-release/commit-analyzer',
      {
        preset,
        parserOpts,
        releaseRules: require('./rules.cjs')(tags),
      },
    ],
    ['@semantic-release/release-notes-generator', { preset, parserOpts }],
    [
      '@semantic-release/github',
      { successCommentCondition: false, failCommentCondition: false, releasedLabels: false },
    ],
  ],
};
