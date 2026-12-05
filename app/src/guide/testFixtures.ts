import type { ChannelDay } from "@stationbreak/core/src/engine/lineup/channelDays";
import type { ScheduleBlock } from "@stationbreak/core/src/model/schedule";
import { unusableSource } from "@stationbreak/core/src/engine/lineup/lineup";
import type { GuideInput, ProgramInfo } from "./guideModel";

// Synthetic fixtures for the guide tests: fake channel days carrying only what the model reads.

export const MIN = 60_000;
// 2026-11-11T20:00:00Z, a half-hour boundary.
export const T0 = 1_794_427_200_000;

export type Spec = readonly [
  startMin: number,
  endMin: number,
  item: string | null,
  offsetMin?: number,
];

/** An item spec that stands for a station break (rules format 5). */
export const BREAK_SPEC = "<break>";

export function blocksOf(specs: readonly Spec[]): ScheduleBlock[] {
  return specs.map(([s, e, item, off]) => ({
    startMs: BigInt(T0 + s * MIN),
    endMs: BigInt(T0 + e * MIN),
    content:
      item === null
        ? { kind: "Slate" as const }
        : item === BREAK_SPEC
          ? { kind: "Break" as const }
          : {
              kind: "Program" as const,
              itemId: item as never,
              mediaStartOffsetMs: BigInt((off ?? 0) * MIN),
            },
  }));
}

export function dayOf(
  number: number,
  specs: readonly Spec[],
  hidden: ChannelDay["hidden"] = null,
  // A channel the app cannot read has no mark key; a test that wants another kind passes it.
  source: {
    readonly kind: string;
    readonly recipeKey?: string;
  } = unusableSource("{}"),
): ChannelDay {
  return {
    channel: {
      id: { idKind: "ChannelId", value: `ch-${number}` },
      defaultNumber: number,
      numberOverride: null,
      source,
    },
    name: `Channel ${number}`,
    hidden,
    day: { blocks: blocksOf(specs) },
  } as unknown as ChannelDay;
}

export const describe_ = (itemId: string): ProgramInfo | null =>
  itemId === "gone"
    ? null
    : {
        title: `Title ${itemId}`,
        seriesName: itemId.startsWith("ep") ? `Series ${itemId}` : null,
        kind: itemId.startsWith("ep") ? "Episode" : "Movie",
        seasonNumber: itemId.startsWith("ep") ? 1 : null,
        episodeNumber: itemId.startsWith("ep") ? 2 : null,
        productionYear: 2001,
        runtimeMs: 30 * MIN,
      };

export function inputOf(
  days: readonly ChannelDay[],
  extra: Partial<GuideInput> = {},
): GuideInput {
  return { days, nowMs: T0 + 10 * MIN, describe: describe_, ...extra };
}
