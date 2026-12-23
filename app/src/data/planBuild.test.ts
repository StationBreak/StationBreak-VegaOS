// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  canonicalId,
  CollectionNames,
} from "@stationbreak/core/src/model/types";
import { SyntheticLibrary } from "@stationbreak/core/src/synthetic/syntheticLibrary";
import { blankDraft, createChannel } from "@stationbreak/core";
import { snapshotOf } from "../runEngine";
import { BuiltChannels } from "./builtChannels";
import { planAndBuild, type PlanArgs } from "./plan";

// The builder's save (`LiveData.build`) and what the plans after it keep. Synthetic data only.

const { snapshot, names } = snapshotOf(new SyntheticLibrary(300));
const NOW = 1_794_427_200_000n;

function args(store?: NonNullable<PlanArgs["builder"]>["store"]): PlanArgs {
  return {
    server: canonicalId("5e".padStart(32, "0")),
    user: canonicalId("5f".padStart(32, "0")),
    nowMs: NOW,
    offsetMinutes: -300,
    collectionNames: new CollectionNames(new Map()),
    clock: () => 0,
    builder:
      store === undefined ? undefined : { built: new BuiltChannels(), store },
  };
}

// A new channel from a source the library has, planned as the builder screen does.
function create(planned: ReturnType<typeof planAndBuild>, hex = "ab") {
  const draft = {
    ...blankDraft(planned.lineup, null, 7n),
    name: "Mine",
    sources: [{ kind: "genre" as const, key: "Comedy", label: "Comedy" }],
  };
  const plan = createChannel({
    lineup: planned.lineup,
    draft,
    origin: null,
    newId: hex.repeat(16),
    pro: false,
  });
  if (plan.kind !== "edit") throw new Error(plan.reason.kind);
  return plan;
}

const ids = (p: {
  lineup: { channels: readonly { id: { value: string } }[] };
}) => p.lineup.channels.map((c) => c.id.value);

describe("the channel builder's save", () => {
  it("stores the changed lineup, and later replans, resets included, keep the channel", async () => {
    const store = jest.fn().mockResolvedValue(true);
    const planned = planAndBuild(snapshot, names, args(store));
    const plan = create(planned);

    const result = await planned.build?.(planned.lineup, plan.edit, NOW);

    if (result?.kind !== "saved") throw new Error(result?.kind);
    expect(ids(result)).toContain(plan.id.value);
    expect(store).toHaveBeenCalledWith(result.lineup, expect.anything());
    const again = await planned.replanAsync([], NOW, undefined, false);
    expect(ids(again)).toContain(plan.id.value);
    const reset = await planned.replanAsync([], NOW);
    expect(ids(reset)).toContain(plan.id.value);
    // And a reset of that reset.
    expect(ids(await reset.replanAsync([], NOW))).toContain(plan.id.value);
  });

  it("keeps the channel through a reset and then a plain replan of a later session", async () => {
    const store = jest.fn().mockResolvedValue(true);
    const planned = planAndBuild(snapshot, names, args(store));
    const plan = create(planned);
    const result = await planned.build?.(planned.lineup, plan.edit, NOW);
    if (result?.kind !== "saved") throw new Error(result?.kind);
    // The next session: its own record, holding nothing, over the stored lineup.
    const next = planAndBuild(snapshot, names, {
      ...args(store),
      stored: { lineup: result.lineup, meta: planned.meta },
    });
    const reset = await next.replanAsync([], NOW);
    expect(ids(reset)).toContain(plan.id.value);
    const after = await reset.replanAsync([], NOW, undefined, false);
    expect(ids(after)).toContain(plan.id.value);
  });

  it("a replan running while a channel is built keeps it", async () => {
    const planned = planAndBuild(
      snapshot,
      names,
      args(jest.fn().mockResolvedValue(true)),
    );
    const plan = create(planned);
    const running = planned.replanAsync([], NOW, undefined, false);
    await planned.build?.(planned.lineup, plan.edit, NOW);
    expect(ids(await running)).toContain(plan.id.value);
  });

  it("a run that missed a build neither drops the channel nor overwrites it", async () => {
    const shared = args(jest.fn().mockResolvedValue(true));
    const first = planAndBuild(snapshot, names, shared);
    const other = planAndBuild(snapshot, names, shared);
    const plan = create(first);
    await first.build?.(first.lineup, plan.edit, NOW);

    const second = create(other, "cd");
    const saved = await other.build?.(other.lineup, second.edit, NOW);

    if (saved?.kind !== "saved") throw new Error(saved?.kind);
    expect(ids(saved)).toEqual(
      expect.arrayContaining([plan.id.value, second.id.value]),
    );
  });

  it("a second build over the same lineup keeps the first channel", async () => {
    const planned = planAndBuild(
      snapshot,
      names,
      args(jest.fn().mockResolvedValue(true)),
    );
    const first = create(planned);
    const second = create(planned, "cd");
    await planned.build?.(planned.lineup, first.edit, NOW);
    const saved = await planned.build?.(planned.lineup, second.edit, NOW);

    if (saved?.kind !== "saved") throw new Error(saved?.kind);
    expect(ids(saved)).toEqual(
      expect.arrayContaining([first.id.value, second.id.value]),
    );
  });

  it("changes nothing when the lineup cannot be stored", async () => {
    const store = jest.fn().mockResolvedValue(false);
    const planned = planAndBuild(snapshot, names, args(store));
    const plan = create(planned);

    expect(await planned.build?.(planned.lineup, plan.edit, NOW)).toEqual({
      kind: "failed",
    });
    const again = await planned.replanAsync([], NOW, undefined, false);
    expect(ids(again)).not.toContain(plan.id.value);
  });

  it("says why the engine refused an edit, and stores nothing", async () => {
    const store = jest.fn().mockResolvedValue(true);
    const planned = planAndBuild(snapshot, names, args(store));
    const plan = create(planned);
    const saved = await planned.build?.(planned.lineup, plan.edit, NOW);
    if (saved?.kind !== "saved") throw new Error(saved?.kind);

    expect(await planned.build?.(saved.lineup, plan.edit, NOW)).toEqual({
      kind: "refused",
      refusal: { kind: "idTaken" },
    });
    expect(store).toHaveBeenCalledTimes(1);
  });

  it("offers no save with nowhere to store", () => {
    expect(planAndBuild(snapshot, names, args()).build).toBeUndefined();
  });
});
