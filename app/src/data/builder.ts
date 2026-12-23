// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  LineupEdits,
  rolled,
  type EditRefusal,
  type Lineup,
  type LineupEdit,
} from "@stationbreak/core";
import { nextBoundary } from "./plan";
import type { StoredLineups } from "./serverSource";

/** What a build did. */
export type BuildResult =
  | { readonly kind: "saved"; readonly lineup: Lineup }
  | { readonly kind: "refused"; readonly refusal: EditRefusal }
  /** The lineup could not be read or stored: nothing changed. */
  | { readonly kind: "failed" };

/** The channel builder over one account's stored lineup (Fire's `LineupService.edit`): the file is the only truth. */
export interface Builder {
  /** The stored lineup, or null when there is none to read. */
  readonly latest: () => Promise<Lineup | null>;
  /** `edit` (a core builder plan) applied to the stored lineup at `nowMs`, and stored. */
  readonly build: (edit: LineupEdit, nowMs: bigint) => Promise<BuildResult>;
}

// Each try reads the file again; another write lands in between only while something else is saving.
const MAX_BUILD_ATTEMPTS = 3;

export function builderOf(
  lineups: StoredLineups,
  server: string,
  user: string,
): Builder {
  return {
    latest: async () => (await lineups.start(server, user)).lineup,
    build: async (edit, nowMs) => {
      for (let attempt = 0; attempt < MAX_BUILD_ATTEMPTS; attempt++) {
        const start = await lineups.start(server, user);
        if (start.lineup === null || !start.writable) break;
        const now = rolled(start.lineup, nowMs, start.moveMarkerMs);
        const outcome = LineupEdits.apply(
          now,
          edit,
          nowMs,
          nextBoundary(nowMs, now.utcOffsetMinutes, now.serverId),
        );
        if (outcome.kind === "refused") {
          return { kind: "refused", refusal: outcome.refusal };
        }
        const saved = await lineups.save(
          server,
          user,
          outcome.lineup,
          start.meta,
          undefined,
          start.revision,
          true,
        );
        if (saved === true) return { kind: "saved", lineup: outcome.lineup };
        if (saved !== "changed") break;
      }
      return { kind: "failed" };
    },
  };
}
