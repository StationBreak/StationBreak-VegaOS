// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// A server or user ID as the planner uses it: 32 lower-case hex digits. Anything else gets no key, so no entry.
const PLANNER_ID = /^[0-9a-f]{32}$/;

/** The store key `prefix` + `server` + `user`, or null when either is not a planner ID. One rule for every per-account record. */
export function plannerKey(
  prefix: string,
  server: string,
  user: string,
): string | null {
  if (!PLANNER_ID.test(server) || !PLANNER_ID.test(user)) return null;
  return `${prefix}${server}.${user}`;
}
