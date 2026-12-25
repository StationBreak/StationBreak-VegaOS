// The channels moved up to their band's floor that the viewer has not been told of yet (Fire `peekMovedNotices` and
// `GuideViewModel.startMovedNote`, #1097/#1107). The note is read while the guide is open with Family Mode off, and
// dismissing it is the acknowledgement. A save that fails leaves the notices pending for the next opening.

import { useEffect, useMemo, useState } from "react";
import {
  displayName,
  MovedNotice,
  StarterCatalog,
  type Lineup,
} from "@stationbreak/core";
import type { LineupResult } from "../data";

export interface MovedChannel {
  readonly name: string;
  readonly from: number;
  readonly to: number;
}

// The notices of lineups already told of: a lineup planned before the save still holds them.
const told = new Set<string>();

const keysOf = (lineup: Lineup): string[] =>
  lineup.movedNotices.map(
    (n) =>
      `${lineup.serverId}/${lineup.userId}/${n.id.value}/${n.from}/${n.to}`,
  );

/** The note's rows, by new number, then name. */
export function movedChannels(lineup: Lineup, nowMs: bigint): MovedChannel[] {
  const byId = new Map(lineup.channels.map((c) => [c.id.value, c]));
  return MovedNotice.live(
    lineup.movedNotices,
    new Set(byId.keys()),
    MovedNotice.dayOf(nowMs),
  )
    .flatMap((n) => {
      const channel = byId.get(n.id.value);
      if (channel === undefined) return [];
      const name = displayName(channel, StarterCatalog);
      return [{ name, from: n.from, to: n.to }];
    })
    .sort((a, b) => a.to - b.to || (a.name < b.name ? -1 : 1));
}

const NONE: readonly MovedChannel[] = [];

export function useMovedNote(
  run: LineupResult,
  guideOpen: boolean,
  locked: boolean,
): { readonly moved: readonly MovedChannel[]; readonly dismiss: () => void } {
  // Dismissed in this opening of the guide; the next one asks the lineup again.
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    if (!guideOpen) setDismissed(false);
  }, [guideOpen]);
  const shown = guideOpen && !locked && !dismissed;
  const moved = useMemo(() => {
    if (!shown || keysOf(run.lineup).every((k) => told.has(k))) return NONE;
    return movedChannels(run.lineup, BigInt(Date.now()));
  }, [shown, run]);
  const dismiss = () => {
    setDismissed(true);
    const keys = keysOf(run.lineup);
    const save = run.edit;
    const saving =
      save === undefined
        ? Promise.resolve(true)
        : save({ kind: "acknowledgeMoved" }, BigInt(Date.now())).then(
            (outcome) => outcome.kind === "saved",
          );
    saving.then(
      (saved) => {
        if (saved) keys.forEach((k) => told.add(k));
      },
      () => undefined,
    );
  };
  return { moved, dismiss };
}
