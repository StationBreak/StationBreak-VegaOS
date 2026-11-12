import {
  SyntheticLibrary,
  type SyntheticItem,
} from "@stationbreak/core/src/testing/syntheticLibrary";
import type { ProgramInfo } from "../guide/guideModel";

// What the guide and the banner show of a programme, for the made-up demo library only: item id to its (fake) title. A
// server lineup has no such lookup yet: `LineupResult` carries today's days but not the item names (the server source
// keeps them in `built.names` and drops them), so for a server lineup `describe` gives null. Synthetic data only.

export function syntheticDescribe(
  librarySize: number,
): (itemId: string) => ProgramInfo | null {
  const byId = new Map<string, SyntheticItem>();
  for (const item of new SyntheticLibrary(librarySize).items()) {
    byId.set(item.id, item);
  }
  return (itemId) => {
    const m = byId.get(itemId);
    if (m === undefined || (m.kind !== "Movie" && m.kind !== "Episode")) {
      return null;
    }
    return {
      title: m.name,
      seriesName: null,
      kind: m.kind,
      seasonNumber: m.seasonNumber,
      episodeNumber: m.episodeNumber,
      productionYear: m.productionYear,
      runtimeMs: m.runtimeMs === null ? null : Number(m.runtimeMs),
    };
  };
}

/** Describes nothing: titles are not available for this lineup. */
export const noDescribe = (): ProgramInfo | null => null;
