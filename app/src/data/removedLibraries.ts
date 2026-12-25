// A library unticked in Settings leaves the air before "Saved.": today's days are repaired over the snapshot the lineup was
// built from (core `repairedDay`), so nothing is asked of the server, and the lineup built afterwards keeps them for the day.
// Fire `BuiltInScheduleSource`'s selection repair. No React or Vega imports.
import { repairedDay, type ChannelDay } from "@stationbreak/core";
import type { LineupResult } from "./lineupSource";
import { yieldNow } from "./yieldNow";

/** `run` with its days repaired for the libraries not in `ticked`, a turn between two days; `run` itself when none left. */
export async function withoutLibraries(
  run: LineupResult,
  ticked: ReadonlySet<string>,
  atMs: bigint,
): Promise<LineupResult> {
  const gone = new Set(
    run.library.snapshot.items
      .filter((entry) => !ticked.has(entry.libraryId))
      .map((entry) => entry.item.id),
  );
  if (gone.size === 0) return run;
  const days: ChannelDay[] = [];
  for (const day of run.days) {
    days.push(repairedDay(day, atMs, gone));
    await yieldNow();
  }
  return { ...run, days };
}

/** `built` with today's repaired days in place of the ones it built for the same channel and day. */
export function keepingDays(
  built: LineupResult,
  repaired: readonly ChannelDay[],
): LineupResult {
  const kept = new Map(repaired.map((day) => [day.channel.id.value, day]));
  return {
    ...built,
    days: built.days.map((day) => {
      const before = kept.get(day.channel.id.value);
      return before !== undefined && before.n === day.n ? before : day;
    }),
  };
}
