// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  blankDraft,
  createChannel,
  deleteChannel,
  type Lineup,
} from "@stationbreak/core";
import {
  canonicalId,
  CollectionNames,
} from "@stationbreak/core/src/model/types";
import { SyntheticLibrary } from "@stationbreak/core/src/synthetic/syntheticLibrary";
import { slottedFileKeyValueStore } from "../kids/slottedFileStore";
import { LineupFileStore } from "../lineup/lineupFileStore";
import { LineupKeeper } from "../lineup/lineupKeeper";
import type { FilePort } from "../platform/filePort";
import { snapshotOf } from "../runEngine";
import { builderOf } from "./builder";
import { planAndBuild, type PlanArgs } from "./plan";

// The channel builder's save over the real stored lineup, and what later plans keep. Synthetic data only.

const { snapshot, names } = snapshotOf(new SyntheticLibrary(300));
const NOW = 1_794_427_200_000n;
const SERVER = canonicalId("5e".padStart(32, "0"));
const USER = canonicalId("5f".padStart(32, "0"));

class FakeFiles implements FilePort {
  readonly files = new Map<string, string>();
  failWrite = false;
  async exists(path: string) {
    return this.files.has(path);
  }
  async read(path: string) {
    const text = this.files.get(path);
    if (text === undefined) throw new Error("missing");
    return text;
  }
  async write(path: string, text: string) {
    if (this.failWrite) throw new Error("io");
    if (this.files.has(path)) throw new Error("AlreadyExists");
    this.files.set(path, text);
  }
  async remove(path: string) {
    this.files.delete(path);
  }
}

// An account with a planned lineup stored, and a run over it.
async function world() {
  const files = new FakeFiles();
  const keeper = new LineupKeeper(
    new LineupFileStore(slottedFileKeyValueStore(files)),
  );
  const builder = builderOf(keeper, SERVER, USER);
  const args: PlanArgs = {
    server: SERVER,
    user: USER,
    nowMs: NOW,
    offsetMinutes: 0,
    collectionNames: new CollectionNames(new Map()),
    clock: () => 0,
    builder,
  };
  const first = planAndBuild(snapshot, names, args);
  await keeper.start(SERVER, USER);
  await keeper.save(SERVER, USER, first.lineup, first.meta);
  const run = planAndBuild(snapshot, names, {
    ...args,
    stored: { lineup: first.lineup, meta: first.meta },
  });
  const stored = async () => (await builder.latest())!;
  return { files, keeper, builder, run, stored };
}

// A new channel from a source the library has, planned as the builder screen does.
function create(lineup: Lineup, hex = "ab") {
  const plan = createChannel({
    lineup,
    draft: {
      ...blankDraft(lineup, null, 7n),
      name: "Mine",
      sources: [{ kind: "genre", key: "Comedy", label: "Comedy" }],
    },
    origin: null,
    newId: hex.repeat(16),
    pro: false,
  });
  if (plan.kind !== "edit") throw new Error(plan.reason.kind);
  return plan;
}

const ids = (lineup: Lineup) => lineup.channels.map((c) => c.id.value);

describe("the channel builder's save", () => {
  it("stores the channel, and later plans from the older run keep it", async () => {
    const { keeper, builder, run, stored } = await world();
    const plan = create(run.lineup);

    const result = await builder.build(plan.edit, NOW);

    expect(result.kind).toBe("saved");
    const again = await run.replanAsync([], NOW, undefined, false);
    expect(ids(again.lineup)).toContain(plan.id.value);
    const reset = await run.replanAsync([], NOW);
    expect(ids(reset.lineup)).toContain(plan.id.value);
    // A plan that never saw it (the fetch behind the screen) does not write it away.
    await keeper.save(SERVER, USER, run.lineup, run.meta);
    expect(ids(await stored())).toContain(plan.id.value);
  });

  it("keeps both of two builds made at once", async () => {
    const { builder, run, stored } = await world();
    const a = create(run.lineup);
    const b = create(run.lineup, "cd");

    await Promise.all([builder.build(a.edit, NOW), builder.build(b.edit, NOW)]);

    // The second takes another number: the plan's was free when both were planned.
    expect(ids(await stored())).toEqual(
      expect.arrayContaining([a.id.value, b.id.value]),
    );
  });

  it("does not bring a deleted channel back from an older run", async () => {
    const { keeper, builder, run, stored } = await world();
    const plan = create(run.lineup);
    const made = await builder.build(plan.edit, NOW);
    if (made.kind !== "saved") throw new Error(made.kind);
    const older = await run.replanAsync([], NOW, undefined, false);
    const gone = deleteChannel(made.lineup, plan.id, false);
    if (gone.kind !== "edit") throw new Error(gone.reason.kind);
    await builder.build(gone.edit, NOW);

    await keeper.save(SERVER, USER, older.lineup, older.meta);
    const again = await older.replanAsync([], NOW, undefined, false);

    expect(ids(await stored())).not.toContain(plan.id.value);
    expect(ids(again.lineup)).not.toContain(plan.id.value);
  });

  it("keeps the file through Reset channels' forget while it holds the viewer's channels", async () => {
    const { keeper, builder, run, stored } = await world();
    const plan = create(run.lineup);
    await builder.build(plan.edit, NOW);

    expect(await keeper.forget(SERVER, USER)).toBe(true);

    expect(ids(await stored())).toContain(plan.id.value);
  });

  it("changes nothing when the lineup cannot be stored", async () => {
    const { files, builder, run, stored } = await world();
    const plan = create(run.lineup);
    files.failWrite = true;

    expect(await builder.build(plan.edit, NOW)).toEqual({ kind: "failed" });
    files.failWrite = false;
    expect(ids(await stored())).not.toContain(plan.id.value);
  });

  it("says why the engine refused an edit", async () => {
    const { builder, run } = await world();
    const plan = create(run.lineup);
    await builder.build(plan.edit, NOW);

    expect(await builder.build(plan.edit, NOW)).toEqual({
      kind: "refused",
      refusal: { kind: "idTaken" },
    });
  });

  it("offers no save with nowhere to store", async () => {
    const { run } = await world();
    expect(run.build).toBeDefined();
    const bare = planAndBuild(snapshot, names, {
      server: SERVER,
      user: USER,
      nowMs: NOW,
      offsetMinutes: 0,
      collectionNames: new CollectionNames(new Map()),
      clock: () => 0,
    });
    expect(bare.build).toBeUndefined();
  });
});
