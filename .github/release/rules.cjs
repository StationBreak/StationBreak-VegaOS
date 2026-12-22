// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
//
// What each commit releases, given the repository's tags. While there is no 1.0.0 or later, a breaking change raises
// MINOR (SemVer 0.x): 1.0.0 is a tag the owner makes by hand. The last rule matches every commit, so each merge
// releases at least a patch.
module.exports = (tags) => [
  { breaking: true, release: tags.some((tag) => /^v[1-9]\d*\.\d+\.\d+$/.test(tag)) ? 'major' : 'minor' },
  { type: 'feat', release: 'minor' },
  { release: 'patch' },
];
