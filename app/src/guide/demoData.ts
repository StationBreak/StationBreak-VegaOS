import {
  canonicalId,
  CollectionNames,
  type CanonicalId,
  type RuleSnapshot,
} from "@stationbreak/core";
import {
  channelNumber,
  type Lineup,
} from "@stationbreak/core";
import { LineupPlanner } from "@stationbreak/core";
import {
  channelDays,
  type ChannelDay,
} from "@stationbreak/core";
import { RecipeResolver } from "@stationbreak/core";
import { StarterCatalog } from "@stationbreak/core";
import {
  epochNumber,
  epochStart,
} from "@stationbreak/core";
import {
  SyntheticLibrary,
  syntheticSnapshot,
  type SyntheticItem,
} from "@stationbreak/core";
import type { ProgramInfo } from "./guideModel";

// Guide data for the demo: the synthetic library, planned and laid out the way `app/src/runEngine.ts` does it, but
// keeping the days (runEngine keeps only what the status screen needs) and adding the next day's. This uses
// the shared `syntheticSnapshot`. Synthetic data only.

const SERVER: CanonicalId = canonicalId("5e".padStart(32, "0"));
const USER: CanonicalId = canonicalId("5f".padStart(32, "0"));

export interface DemoGuideData {
  readonly days: readonly ChannelDay[];
  readonly nextDays: readonly ChannelDay[];
  readonly describe: (itemId: string) => ProgramInfo | null;
  /** A channel number to open on: the first channel. */
  readonly currentChannel: number | null;
}

function snapshotOf(library: SyntheticLibrary): {
  snapshot: RuleSnapshot;
  byId: Map<string, SyntheticItem>;
} {
  return {
    snapshot: syntheticSnapshot(library),
    byId: new Map(
      [...library.items()]
        .filter((i) => i.kind === "Movie" || i.kind === "Episode")
        .map((m) => [m.id, m]),
    ),
  };
}

export function buildDemoGuideData(
  librarySize: number,
  nowMs: number,
): DemoGuideData {
  const now = BigInt(nowMs);
  const d = new Date(nowMs);
  const offsetMinutes = -Math.max(
    new Date(d.getFullYear(), 0, 1).getTimezoneOffset(),
    new Date(d.getFullYear(), 6, 1).getTimezoneOffset(),
  );
  const { snapshot, byId } = snapshotOf(new SyntheticLibrary(librarySize));
  const settings = RecipeResolver.leftoversSettings(
    StarterCatalog.leftovers[0],
    canonicalId("0".repeat(32)),
    offsetMinutes,
  );
  const boundary = epochStart(settings, epochNumber(settings, now) + 1n);
  const lineup: Lineup = LineupPlanner.plan(
    null,
    SERVER,
    USER,
    offsetMinutes,
    snapshot,
    new CollectionNames(new Map()),
    now,
    boundary,
  );
  const read = (cutoffMs: bigint) => ({ ...snapshot, cutoffMs });
  const days = channelDays(lineup, now, read, { extrasFromMs: null });
  // Tomorrow's day for the 6 h window that crosses the boundary; the boundary is the first moment of that day.
  const nextDays = channelDays(lineup, boundary, read, { extrasFromMs: null });
  return {
    days,
    nextDays,
    describe: (itemId) => {
      const m = byId.get(itemId);
      if (m === undefined) {
        return null;
      }
      return {
        title: m.name,
        seriesName: null,
        kind: m.kind === "Episode" ? "Episode" : "Movie",
        seasonNumber: m.seasonNumber,
        episodeNumber: m.episodeNumber,
        productionYear: m.productionYear,
        runtimeMs: m.runtimeMs === null ? null : Number(m.runtimeMs),
      };
    },
    currentChannel: days.length > 0 ? channelNumber(days[0].channel) : null,
  };
}
