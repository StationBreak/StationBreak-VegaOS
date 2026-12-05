import {
  canonicalId,
  CollectionNames,
} from "@stationbreak/core/src/model/types";
import { LineupDefaults } from "@stationbreak/core/src/engine/lineup/lineupDefaults";
import { buildSnapshot } from "./snapshotBuilder";
import { planAndBuild } from "./plan";
import {
  CLUSTER_YEARS,
  LONG_FILM_PATTERNS,
  LONG_SERIES,
  longFilmMinutes,
  seedHours,
  throwawaySeed,
  type SeedProfile,
} from "./testing/throwawaySeed";

// The throwaway server's synthetic seed (tools/throwaway-server/seed-media.sh) and what the planner makes of it. A recipe's starter channel
// needs its whole pool to hold MIN_AIRABLE_RUNTIME_MS (12 hours) of airable runtime (`LineupPlanner.ranked`; the Fire's `LineupDefaults.kt`, the
// same number). The first choice finalises however few recipes qualify (Fire #1246, #1250), so every seed gets at least the Odds & Ends channels;
// what differs is how many STARTER channels qualify. The DEFAULT seed (clips of 2 to 6 minutes, about 6 hours in all) fills none; the SB_LONG=1
// seed fills two; SB_LONG=1 SB_CLUSTER=1 (the years clustered) fills three. Before the Vega engine took #1250 a first choice needed five
// qualifying recipes, so the real clustered seed (three) built no channel at all ("No channels on the air yet") on the stick.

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

  const startersOn = (r: ReturnType<typeof planned>["result"]) =>
    r.lineup.channels.filter(
      (c) => c.state === "on" && c.source.kind === "starter",
    ).length;

  it("the default seed (clips of 2 to 6 minutes) is under the 12-hour floor: no starter channel fills, only the four Odds & Ends air", () => {
    const hours = seedHours(throwawaySeed("short"));
    expect(hours).toBeLessThan(
      Number(LineupDefaults.MIN_AIRABLE_RUNTIME_MS) / 3_600_000,
    );
    const { result } = planned("short");
    expect(result.lineup.finalised).toBe(true);
    expect(startersOn(result)).toBe(0);
    expect(result.days.filter((d) => d.hidden === null)).toHaveLength(4);
  });

  it("the SB_LONG=1 seed alone is long enough but its years are spread: two starters fill", () => {
    expect(seedHours(throwawaySeed("long"))).toBeGreaterThan(
      Number(LineupDefaults.MIN_AIRABLE_RUNTIME_MS) / 3_600_000,
    );
    const { result } = planned("long");
    expect(result.lineup.finalised).toBe(true);
    expect(startersOn(result)).toBe(2);
    expect(
      result.days.filter((d) => d.hidden === null).length,
    ).toBeGreaterThanOrEqual(5);
  });

  it("the SB_LONG=1 SB_CLUSTER=1 seed has three qualifying recipes: under the old five-recipe threshold, and it now finalises with channels on air", () => {
    const { result } = planned("long-clustered");
    // The pre-fix reason: three starters qualify, fewer than the five the engine once needed, so the lineup stayed unfinalised and empty.
    expect(startersOn(result)).toBe(3);
    expect(result.lineup.finalised).toBe(true);
    const shown = result.days.filter((d) => d.hidden === null);
    expect(shown.length).toBeGreaterThanOrEqual(5);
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
        /"([A-H])\|([^|]+)\|([^|]+)\|([^|]+)\|(\d+)\|([^|]*)\|(\d+)"/g,
      ),
    ]
      .filter((m) => m[6] !== "" && m[7] !== undefined)
      .map((m) => ({
        letter: m[1],
        studio: m[4],
        rating: m[2],
        genres: m[3].split(","),
        year: Number(m[5]),
        tag: m[6],
        minutes: Number(m[7]),
      }));
    expect(lines).toEqual(LONG_SERIES);
    // The film length: `(80 + (i * 13) % 50) * 60`.
    expect(script).toContain("(80 + (i * 13) % 50) * 60");
    expect(longFilmMinutes(1)).toBe(93);
    // The film patterns: `"rating|genres"` lines of the long block, used by number mod 10.
    const patternBlock = script.slice(
      script.indexOf("patterns=(", script.indexOf("used by number mod 10")),
    );
    const patterns = [
      ...patternBlock
        .slice(0, patternBlock.indexOf(")"))
        .matchAll(/"([^|"]+)\|([^"]+)"/g),
    ].map((m) => ({ rating: m[1], genres: m[2].split(",") }));
    expect(patterns).toHaveLength(10);
    expect(patterns).toEqual(LONG_FILM_PATTERNS);
    // The pattern of film `i` is `patterns[i % 10]` in the long block (the default block uses `(i - 1) % 10`, which would
    // shift every film by one), and a film's studio is `Synthetic Studio (1 + i % 3)`, as the seed here models it (series
    // studios are read from the lines above).
    expect(script).toContain(
      "IFS='|' read -r rating genres <<<\"${patterns[$((i % 10))]}\"",
    );
    expect(script).toContain('studio="Synthetic Studio $((1 + i % 3))"');
    // SB_CLUSTER: the series years by letter and the film year formula.
    expect(script).toContain(`cluster_years=(${CLUSTER_YEARS.join(" ")})`);
    expect(script).toContain("year=$((1985 + (i * 7) % 40))");
    expect(script).toContain("SB_CLUSTER=1 needs SB_LONG=1");
  });
});
