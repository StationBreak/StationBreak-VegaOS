// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { Lineup, LineupChannel } from "./lineup";
import { canHoldAddedMark } from "./lineup";
import type { PoolPolicy } from "../poolPolicy";
import { Ceilings, claimOrderOf } from "./channelDays";
import { CurationTables } from "./curationTables";
import { channelSourceText } from "./lineupCodec";
import { policyOfChannel } from "./kidStatus";
import { StarterCatalog } from "./starterCatalog";
import type { StarterCatalogView } from "./recipe";

// Everything of a lineup that a day's pool and empty reason depend on, as text (the reference's `LineupDays.inputsJsonOf`;
// `persistedDays.ts` digests it into the days' key). Two lineups whose days are the same give the same text whatever their
// numbers and names:
// - the server and the UTC offset, which every starter and leftovers channel's settings derive from;
// - every channel, by ID: its state (on, hidden or on the shelf), its source as stored but for the name in its rules, the
//   ceiling it is scheduled under (`Ceilings.of`) and its pool policy (`policyOfChannel`, across days), where a number counts
//   (the Kids band holds a channel to PG and to made-for-kids content), when it leaves and since when it is on;
// - the order the leftovers channels claim in (`claimOrderOf`), the one other place numbers count;
// - the move marker, when the extras filter starts to apply, the "Use my collections" flag, the curation basis, the catalog's version and the
//   curation's (`CurationTables.VERSION_NAME`).
// Not `viewerChoice`, `shelfReason` or `viewerChoicesKnown`: no day depends on them.

function sourceWithoutName(channel: LineupChannel): string {
  const source = channel.source;
  switch (source.kind) {
    case "starter":
      return channelSourceText({
        ...source,
        rules: { ...source.rules, name: null },
        previousRules:
          source.previousRules === null
            ? null
            : { ...source.previousRules, name: null },
      });
    case "custom":
      return channelSourceText({
        ...source,
        rules: { ...source.rules, name: null },
      });
    case "leftovers":
    case "unusable":
      return channelSourceText(source);
  }
}

function channelInputs(
  channel: LineupChannel,
  lineup: Lineup,
  ceilings: Ceilings,
): readonly unknown[] {
  const policy: PoolPolicy = policyOfChannel(channel, lineup);
  const basis = lineup.curationBasis;
  return [
    channel.id.value,
    channel.state,
    ceilings.of(channel),
    policy.kind,
    channel.leavesAtMs,
    sourceWithoutName(channel),
    // When a channel on the air started: its days before then are empty.
    channel.state === "on" ? channel.onSinceMs : null,
    // An unedited starter's days follow the household flag, and the flag before the basis's boundary.
    canHoldAddedMark(channel.source)
      ? [
          lineup.useMyCollections,
          basis === null ? null : basis.fromMs,
          basis === null ? null : basis.household,
        ]
      : null,
  ];
}

/** The day inputs of `lineup` as text (a bigint as `<n>n`), for `extrasFromMs` as `channelDays` is given it and the move marker. */
export function lineupDayInputs(
  lineup: Lineup,
  extrasFromMs: bigint | null,
  catalog: StarterCatalogView = StarterCatalog,
  moveMarkerMs: bigint | null = null,
): string {
  const ceilings = new Ceilings(catalog, lineup.catalogVersion);
  const basis = lineup.curationBasis;
  return JSON.stringify(
    [
      lineup.serverId,
      lineup.utcOffsetMinutes,
      [...lineup.channels]
        .sort((a, b) => (a.id.value < b.id.value ? -1 : 1))
        .map((c) => channelInputs(c, lineup, ceilings)),
      claimOrderOf(lineup, ceilings).map((c) => c.id.value),
      extrasFromMs,
      lineup.useMyCollections,
      basis === null
        ? null
        : [
            basis.fromMs,
            basis.household,
            [...basis.on].map((id) => id.value).sort(),
          ],
      catalog.version,
      CurationTables.VERSION_NAME,
      // Custom channels and edited starters read as format 7 for the days after it (`moveMarker.ts`).
      moveMarkerMs,
    ],
    (_key, value: unknown) => (typeof value === "bigint" ? `${value}n` : value),
  );
}
