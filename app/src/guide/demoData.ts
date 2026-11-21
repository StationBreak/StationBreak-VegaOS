import {
  canonicalId,
  CollectionNames,
  type CanonicalId,
  type RuleItem,
  type RuleSeries,
  type RuleSnapshot,
} from "@stationbreak/core/src/model/types";
import {
  channelNumber,
  type Lineup,
} from "@stationbreak/core/src/engine/lineup/lineup";
import { LineupPlanner } from "@stationbreak/core/src/engine/lineup/lineupPlanner";
import {
  channelDays,
  type ChannelDay,
} from "@stationbreak/core/src/engine/lineup/channelDays";
import { RecipeResolver } from "@stationbreak/core/src/engine/lineup/recipeResolver";
import { StarterCatalog } from "@stationbreak/core/src/engine/lineup/starterCatalog";
import {
  epochNumber,
  epochStart,
} from "@stationbreak/core/src/scheduler/epochs";
import {
  SyntheticLibrary,
  type SyntheticItem,
} from "@stationbreak/core/src/testing/syntheticLibrary";
import type { ProgramInfo } from "./guideModel";

// Guide data for the demo: the synthetic library, planned and laid out the way `app/src/runEngine.ts` does it, but
// keeping the days (runEngine keeps only what the status screen needs) and adding the next day's. This repeats
// runEngine's snapshot conversion because that file is not this slice's to change; the integrator can replace this
// with an exported `runEngine` helper. Synthetic data only.

const SERVER: CanonicalId = canonicalId("5e".padStart(32, "0"));
const USER: CanonicalId = canonicalId("5f".padStart(32, "0"));
const LONG_MAX = 9_223_372_036_854_775_807n;

export interface DemoGuideData {
  readonly days: readonly ChannelDay[];
  readonly nextDays: readonly ChannelDay[];
  readonly describe: (itemId: string) => ProgramInfo | null;
  /** A channel number to open on: the first channel. */
  readonly currentChannel: number | null;
}

function ruleItemOf(media: SyntheticItem): RuleItem {
  return {
    item: {
      id: canonicalId(media.id),
      kind: media.kind === "Episode" ? "Episode" : "Movie",
      runtimeMs: media.runtimeMs ?? 0n,
      createdAtMs: media.createdAtMs,
      deletedAtMs: null,
      premiereDate: null,
      productionYear: media.productionYear,
      seriesId: media.seriesId === null ? null : canonicalId(media.seriesId),
      seasonNumber: media.seasonNumber,
      episodeNumber: media.episodeNumber,
    },
    libraryId: canonicalId(media.parentId),
    seasonId: null,
    officialRating: media.officialRating,
    genres: media.genres,
    tags: media.tags,
    studios: [],
    name: null,
  };
}

function snapshotOf(library: SyntheticLibrary): {
  snapshot: RuleSnapshot;
  byId: Map<string, SyntheticItem>;
} {
  const media = [...library.items()].filter(
    (i) => i.kind === "Movie" || i.kind === "Episode",
  );
  const series = new Map<CanonicalId, RuleSeries>();
  for (const m of media) {
    if (m.seriesId !== null && !series.has(canonicalId(m.seriesId))) {
      const id = canonicalId(m.seriesId);
      series.set(id, {
        id,
        officialRating: m.officialRating,
        genres: m.genres,
        tags: m.tags,
        studios: [],
        name: null,
        providerIds: new Map(),
      });
    }
  }
  return {
    snapshot: {
      cutoffMs: LONG_MAX,
      libraries: new Set([canonicalId(library.libraryId)]),
      items: media.map(ruleItemOf),
      series,
      collections: new Map(),
      collectionsSynced: true,
    },
    byId: new Map(media.map((m) => [m.id, m])),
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
