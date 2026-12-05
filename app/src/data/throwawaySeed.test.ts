import {
  canonicalId,
  CollectionNames,
} from "@stationbreak/core/src/model/types";
import { LineupDefaults } from "@stationbreak/core/src/engine/lineup/lineupDefaults";
import { buildSnapshot } from "./snapshotBuilder";
import { planAndBuild } from "./plan";
import {
  CLUSTER_YEARS,
  LONG_SERIES,
  longFilmMinutes,
  seedHours,
  throwawaySeed,
  type SeedProfile,
} from "./testing/throwawaySeed";

// The throwaway server's synthetic seed (tools/throwaway-server/seed-media.sh) and what the planner makes of it. A recipe's channel needs its
// whole pool to hold MIN_AIRABLE_RUNTIME_MS (12 hours) of airable runtime (`LineupPlanner.ranked`; the Fire's `LineupDefaults.kt`, the same
// number). The DEFAULT seed (clips of 2 to 6 minutes, about 6 hours in all) never reaches it, so the guide is empty ("No channels on the air
// yet"); the SB_LONG=1 seed (realistic lengths) is long enough but its years are spread over 1955-2024 and 1975-2021, so no decade pool holds the
// 12 hours and the guide is empty too; SB_LONG=1 SB_CLUSTER=1 (the years clustered) builds channels.

const NOW = BigInt(Date.UTC(2026, 11, 3, 20, 0, 0));

function planned(profile: SeedProfile) {
  const built = buildSnapshot(throwawaySeed(profile));
  const result = planAndBuild(built.snapshot, built.names, {
    server: canonicalId("5e".padStart(32, "0")),
    user: canonicalId("5f".padStart(32, "0")),
    nowMs: NOW,
    offsetMinutes: -300,
    collectionNames: new CollectionNames(new Map()),
    clock: () => 0,
  });
  return { built, result };
}

describe("the throwaway server's synthetic seed", () => {
  it("is all usable: no item is dropped by the snapshot builder, in any profile", () => {
    for (const profile of ["short", "long", "long-clustered"] as const) {
      const built = buildSnapshot(throwawaySeed(profile));
      expect(built.dropped).toEqual({});
    }
  });

  it("the default seed (clips of 2 to 6 minutes) is under the planner's 12-hour floor and builds NO channels", () => {
    const hours = seedHours(throwawaySeed("short"));
    expect(hours).toBeLessThan(
      Number(LineupDefaults.MIN_AIRABLE_RUNTIME_MS) / 3_600_000,
    );
    const { result } = planned("short");
    expect(result.days.filter((d) => d.hidden === null)).toHaveLength(0);
  });

  it("the SB_LONG=1 seed alone is long enough but its years are spread: it still builds NO channels", () => {
    expect(seedHours(throwawaySeed("long"))).toBeGreaterThan(
      Number(LineupDefaults.MIN_AIRABLE_RUNTIME_MS) / 3_600_000,
    );
    const { result } = planned("long");
    expect(result.days.filter((d) => d.hidden === null)).toHaveLength(0);
  });

  it("the SB_LONG=1 SB_CLUSTER=1 seed builds at least 3 channels with programmes on air", () => {
    const { result } = planned("long-clustered");
    const shown = result.days.filter((d) => d.hidden === null);
    expect(shown.length).toBeGreaterThanOrEqual(3);
    // Something is on air now on at least one of them.
    expect(result.channels.some((c) => c.nowPlaying !== null)).toBe(true);
  });

  it("the long profile here is the script's: its series and film lengths are read from seed-media.sh, so the two cannot drift apart", () => {
    const fs = jest.requireActual<{
      readFileSync(f: string, e: "utf8"): string;
    }>("fs");
    const path = jest.requireActual<{ join(...p: string[]): string }>("path");
    const script = fs.readFileSync(
      path.join(
        __dirname,
        "..",
        "..",
        "..",
        "tools",
        "throwaway-server",
        "seed-media.sh",
      ),
      "utf8",
    );
    // The long block's series lines: "A|TV-PG|Comedy|Synthetic Studio 2|1998|sitcom|30".
    const lines = [
      ...script.matchAll(
        /"([A-H])\|([^|]+)\|([^|]+)\|[^|]+\|(\d+)\|([^|]*)\|(\d+)"/g,
      ),
    ]
      .filter((m) => m[5] !== "" && m[6] !== undefined)
      .map((m) => ({
        letter: m[1],
        rating: m[2],
        genres: m[3].split(","),
        year: Number(m[4]),
        tag: m[5],
        minutes: Number(m[6]),
      }));
    expect(lines).toEqual(LONG_SERIES);
    // The film length: `(80 + (i * 13) % 50) * 60`.
    expect(script).toContain("(80 + (i * 13) % 50) * 60");
    expect(longFilmMinutes(1)).toBe(93);
    // SB_CLUSTER: the series years by letter and the film year formula.
    expect(script).toContain(`cluster_years=(${CLUSTER_YEARS.join(" ")})`);
    expect(script).toContain("year=$((1985 + (i * 7) % 40))");
    expect(script).toContain("SB_CLUSTER=1 needs SB_LONG=1");
  });
});
