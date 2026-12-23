// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  canonicalId,
  CollectionNames,
} from "@stationbreak/core/src/model/types";
import { SyntheticLibrary } from "@stationbreak/core/src/synthetic/syntheticLibrary";
import { blankDraft, createChannel } from "@stationbreak/core";
import { snapshotOf } from "../runEngine";
import { planAndBuild, type PlanArgs } from "./plan";

// The builder's save (`LiveData.build`) and what the plans after it keep. Synthetic data only.

const { snapshot, names } = snapshotOf(new SyntheticLibrary(300));
const NOW = 1_794_427_200_000n;

function args(onBuilt?: PlanArgs["onBuilt"]): PlanArgs {
  return {
    server: canonicalId("5e".padStart(32, "0")),
    user: canonicalId("5f".padStart(32, "0")),
    nowMs: NOW,
    offsetMinutes: -300,
    collectionNames: new CollectionNames(new Map()),
    clock: () => 0,
    onBuilt,
  };
}

// A new channel from a source the library has, planned as the builder screen does.
function create(planned: ReturnType<typeof planAndBuild>) {
  const draft = {
    ...blankDraft(planned.lineup, null, 7n),
    name: "Mine",
    sources: [{ kind: "genre" as const, key: "Comedy", label: "Comedy" }],
  };
  const plan = createChannel({
    lineup: planned.lineup,
    draft,
    origin: null,
    newId: "ab".repeat(16),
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
    const onBuilt = jest.fn().mockResolvedValue(true);
    const planned = planAndBuild(snapshot, names, args(onBuilt));
    const plan = create(planned);

    const result = await planned.build?.(planned.lineup, plan.edit, NOW);

    if (result?.kind !== "saved") throw new Error(result?.kind);
    expect(ids(result)).toContain(plan.id.value);
    expect(onBuilt).toHaveBeenCalledWith(result.lineup, expect.anything());
    const again = await planned.replanAsync([], NOW, undefined, false);
    expect(ids(again)).toContain(plan.id.value);
    const reset = await planned.replanAsync([], NOW);
    expect(ids(reset)).toContain(plan.id.value);
    // And a reset of that reset.
    expect(ids(await reset.replanAsync([], NOW))).toContain(plan.id.value);
  });

  it("changes nothing when the lineup cannot be stored", async () => {
    const onBuilt = jest.fn().mockResolvedValue(false);
    const planned = planAndBuild(snapshot, names, args(onBuilt));
    const plan = create(planned);

    expect(await planned.build?.(planned.lineup, plan.edit, NOW)).toEqual({
      kind: "failed",
    });
    const again = await planned.replanAsync([], NOW, undefined, false);
    expect(ids(again)).not.toContain(plan.id.value);
  });

  it("says why the engine refused an edit, and stores nothing", async () => {
    const onBuilt = jest.fn().mockResolvedValue(true);
    const planned = planAndBuild(snapshot, names, args(onBuilt));
    const plan = create(planned);
    const saved = await planned.build?.(planned.lineup, plan.edit, NOW);
    if (saved?.kind !== "saved") throw new Error(saved?.kind);

    expect(await planned.build?.(saved.lineup, plan.edit, NOW)).toEqual({
      kind: "refused",
      refusal: { kind: "idTaken" },
    });
    expect(onBuilt).toHaveBeenCalledTimes(1);
  });

  it("offers no save with nowhere to store", () => {
    expect(planAndBuild(snapshot, names, args()).build).toBeUndefined();
  });
});
