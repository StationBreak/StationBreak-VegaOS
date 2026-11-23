import { ok, type ServerResult } from "@stationbreak/core";
import { runEngine } from "../runEngine";
import type { LineupResult, LineupSource, LoadArgs } from "./lineupSource";

/** The synthetic path: a made-up library in memory (`runEngine`). Kept alive as the demo and for the device checks. */
export class SyntheticLineupSource implements LineupSource {
  readonly kind = "synthetic";

  constructor(private readonly librarySize: number) {}

  load(args: LoadArgs): Promise<ServerResult<LineupResult>> {
    const run = runEngine({
      librarySize: this.librarySize,
      nowMs: args.nowMs,
      offsetMinutes: args.offsetMinutes,
      clock: args.clock,
    });
    return Promise.resolve(
      ok({
        ...run,
        source: "synthetic",
        nowMs: args.nowMs,
        counts: {
          libraries: 1,
          listedLibraries: 1,
          selectionEmpty: false,
          fetched: run.librarySize,
          items: run.itemCount,
          series: 0,
          collections: 0,
          collectionsSynced: true,
          dropped: {},
        },
      }),
    );
  }
}
