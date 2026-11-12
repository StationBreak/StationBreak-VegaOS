import {
  SyntheticLibrary,
  type SyntheticItem,
} from "@stationbreak/core/src/testing/syntheticLibrary";
import type { ProgramInfo } from "../guide/guideModel";

// A title lookup for the made-up demo library, kept for tests that check the engine's items against the library they came
// from. The screens use `LineupResult.describe` (data/titles.ts), which works for both sources. Synthetic data only.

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
