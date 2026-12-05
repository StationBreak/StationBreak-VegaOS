// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import * as fs from "fs";
import { canonicalId } from "../model/types";
import type { Lineup } from "../engine/lineup/lineup";
import { LineupPlanner } from "../engine/lineup/lineupPlanner";
import { filterExtras } from "../engine/extrasFilter";
import { RecipeResolver } from "../engine/lineup/recipeResolver";
import { StarterCatalog } from "../engine/lineup/starterCatalog";
import { epochNumber, epochStart } from "../scheduler/epochs";
import {
  FIXTURE_PATH_VARIABLE,
  diffDays,
  diffLineup,
  fixtureDaysOf,
  fixtureLineupOf,
  fixturePath,
  loadFixture,
  noCollectionNames,
  report,
  snapshotOf,
  type Fixture,
} from "../testing/agreementFixture";

// The cross-platform agreement test (issue 11): the reference app publishes `synthetic-lineup.json`, a lineup and its
// days built by its own code from a synthetic library. This plans the same lineup and builds the same days with the
// Vega engine and requires them equal, field by field. The file is read from the pinned reference checkout; a pin that
// predates the fixture skips this, and `SB_FIXTURE_PATH` points it at another copy.

const file = fixturePath();

if (!fs.existsSync(file)) {
  test.skip(`agreement: no fixture at ${file} (the pinned reference commit predates it; set ${FIXTURE_PATH_VARIABLE} to run against another copy)`, () => {});
} else {
  describe("agreement with the reference fixture", () => {
    const fixture: Fixture = loadFixture(file);

    // Expected to fail until the catalog and renumbering PRs land; see #388. Remove the mark then.
    test.failing("the fixture is for the versions this port implements", () => {
      expect(fixture.versions.catalog).toBe(StarterCatalog.VERSION);
      expect(fixture.inputs.planner.catalog).toBe(StarterCatalog.VERSION);
    });

    // The lineup the Vega planner chooses from the fixture's inputs; the days are built from it, end to end.
    const planned = (): Lineup => {
      const inputs = fixture.inputs;
      const nowMs = BigInt(inputs.nowMs);
      // The planner reads the snapshot without the extras, taken at the first setup's moment.
      const snapshot = filterExtras(snapshotOf(fixture, nowMs)).snapshot;
      return LineupPlanner.plan(
        null,
        canonicalId(inputs.serverId),
        canonicalId(inputs.userId),
        inputs.standardOffsetMinutes,
        snapshot,
        noCollectionNames(),
        nowMs,
        nextBoundary(nowMs, inputs.standardOffsetMinutes),
        {
          catalog: StarterCatalog,
          withoutCollections: inputs.planner.withoutCollections,
          useMyCollections: inputs.planner.useMyCollections,
        },
      );
    };

    // Expected to fail until the catalog and renumbering PRs land; see #388. Remove the mark then.
    test.failing(
      "the lineup the Vega planner chooses is the reference's, channel by channel",
      () => {
        expect(
          report(diffLineup(fixture.lineup, fixtureLineupOf(planned()))),
        ).toBe("");
      },
    );

    // Expected to fail until the catalog and renumbering PRs land; see #388. Remove the mark then.
    test.failing(
      "the days the Vega engine builds are the reference's, block by block",
      () => {
        // An empty fixture would agree with anything.
        expect(fixture.days).toHaveLength(fixture.inputs.days);
        expect(fixture.days[0].channels.length).toBeGreaterThan(0);
        expect(
          report(diffDays(fixture.days, fixtureDaysOf(planned(), fixture))),
        ).toBe("");
      },
    );
  });
}

// The next broadcast-day start after `nowMs` for a first setup (the reference's `LineupService.nextBoundary` with no
// lineup: the default 24-hour day at the device's standard offset, by the same epoch arithmetic the days use).
function nextBoundary(nowMs: bigint, offsetMinutes: number): bigint {
  const recipe = StarterCatalog.leftovers[0];
  const settings = RecipeResolver.leftoversSettings(
    recipe,
    canonicalId("0".repeat(32)),
    offsetMinutes,
  );
  return epochStart(settings, epochNumber(settings, nowMs) + 1n);
}
