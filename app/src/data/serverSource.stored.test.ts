import {
  AccessToken,
  clientIdentity,
  serverAddress,
  serverId,
  storedSession,
  userId,
} from "@stationbreak/core";
import { JellyfinMediaServer } from "@stationbreak/jellyfin";
import { blankDraft, createChannel } from "@stationbreak/core";
import {
  channelNumber,
  copyLineupChannel,
  starterSource,
} from "@stationbreak/core/src/engine/lineup/lineup";
import {
  genre,
  rules,
} from "@stationbreak/core/src/testing/lineupCodecFixtures";
import { applyChoices, type ViewerChoices } from "../channels/viewerChoices";
import { slottedFileKeyValueStore } from "../kids/slottedFileStore";
import {
  LineupFileStore,
  lineupFileKey,
  MOVE_MARKER_FLOOR_MS,
} from "../lineup/lineupFileStore";
import { LineupKeeper } from "../lineup/lineupKeeper";
import type { FilePort } from "../platform/filePort";
import {
  ALL_LIBRARIES,
  type LibrarySelection,
} from "../libraries/librarySelection";
import { plannerId } from "./snapshotBuilder";
import {
  MAX_PLAN_ATTEMPTS,
  ServerLineupSource,
  type StoredLineups,
} from "./serverSource";
import {
  FakeJellyfin,
  SERVER_ID,
  SYNTHETIC_TOKEN,
  USER_ID,
} from "./testing/fakeJellyfin";
import { saveDays, type StoredDays } from "./storedDays";

// The server path with a stored lineup (Fire's LineupService over this app's two-slot files): the load refreshes what was stored,
// stores what it plans, and reads the v1 choices only when no stored lineup governs. Synthetic data only.

const NOW_MS = 1_794_427_200_000n;
const LATER_MS = NOW_MS + 24n * 3_600_000n;
const server = plannerId(SERVER_ID)!;
const user = plannerId(USER_ID)!;

class FakeFiles implements FilePort {
  readonly files = new Map<string, string>();
  failRead = false;
  async exists(path: string) {
    return this.files.has(path);
  }
  async read(path: string) {
    if (this.failRead) throw new Error("io");
    const text = this.files.get(path);
    if (text === undefined) throw new Error("missing");
    return text;
  }
  async write(path: string, text: string) {
    if (this.files.has(path)) throw new Error("AlreadyExists");
    this.files.set(path, text);
  }
  async remove(path: string) {
    this.files.delete(path);
  }
}

const ticks = () => {
  let t = 0;
  return () => (t += 5);
};

function world(files = new FakeFiles()) {
  const store = new LineupFileStore(slottedFileKeyValueStore(files));
  return { files, store, keeper: new LineupKeeper(store) };
}

async function loadResult(
  keeper: StoredLineups,
  options: {
    choices?: () => Promise<ViewerChoices>;
    selection?: LibrarySelection;
    nowMs?: bigint;
    useMyCollections?: boolean;
    onSource?: (source: ServerLineupSource) => void;
  } = {},
) {
  const fake = new FakeJellyfin();
  const media = new JellyfinMediaServer(
    fake,
    { deviceId: () => Promise.resolve("synthetic-device") },
    clientIdentity("StationBreak", "Synthetic TV", "0.0.1"),
    { timeoutMs: 1000 },
  );
  const resumed = await media.resume(
    storedSession(
      userId(USER_ID),
      new AccessToken(SYNTHETIC_TOKEN),
      serverId(SERVER_ID),
      serverAddress("Https", "media.example", 443),
      null,
    ),
  );
  if (resumed.kind !== "ok") throw new Error("setup");
  const source = new ServerLineupSource(
    media,
    resumed.value,
    options.selection ?? ALL_LIBRARIES,
    options.choices === undefined ? undefined : options.choices,
    { pause: () => Promise.resolve(), now: () => 0 },
    keeper,
    undefined,
    undefined,
    options.useMyCollections,
  );
  options.onSource?.(source);
  return source.load({
    nowMs: options.nowMs ?? NOW_MS,
    offsetMinutes: 0,
    clock: ticks(),
  });
}

async function load(...args: Parameters<typeof loadResult>) {
  const result = await loadResult(...args);
  if (result.kind !== "ok") throw new Error("load failed");
  return result.value;
}

const firstOn = (run: Awaited<ReturnType<typeof load>>) =>
  run.lineup.channels.find((c) => c.state === "on")!;

// The keeper, with a channel change saved during each of the first `edits` attempts: an edit that lands while the refresh
// plans (`read`: right after the stored lineup is read) or after it has planned (`save`: just before its save). Each gives
// `target` the next number from 991.
function editedWhilePlanning(
  keeper: LineupKeeper,
  target: string,
  edits: number,
  when: "read" | "save" = "read",
) {
  const seen = { reads: 0, saves: 0 };
  let last: Awaited<ReturnType<LineupKeeper["start"]>>;
  const edit = async (s: string, u: string) => {
    if (seen.reads > edits) return;
    const edited = applyChoices(
      last.lineup!,
      [
        {
          id: target,
          state: "on",
          numberOverride: 990 + seen.reads,
          optInConfirmed: false,
        },
      ],
      LATER_MS,
      LATER_MS + 24n * 3_600_000n,
    );
    expect(await keeper.save(s, u, edited, last.meta)).toBe(true);
  };
  const lineups: StoredLineups = {
    start: async (s, u) => {
      last = await keeper.start(s, u);
      seen.reads += 1;
      if (when === "read") await edit(s, u);
      return last;
    },
    save: async (s, u, lineup, meta, pause, since) => {
      seen.saves += 1;
      if (when === "save") await edit(s, u);
      return keeper.save(s, u, lineup, meta, pause, since);
    },
    changedSince: (s, u, revision) => keeper.changedSince(s, u, revision),
  };
  return { lineups, seen };
}

const numberIn = (
  lineup: Awaited<ReturnType<typeof load>>["lineup"],
  id: string,
) => channelNumber(lineup.channels.find((c) => c.id.value === id)!);

describe("ServerLineupSource with a stored lineup", () => {
  it("keeps a channel change saved while the refresh plans, and plans again from it", async () => {
    const { files, keeper } = world();
    const target = firstOn(await load(keeper)).id.value;
    const { lineups, seen } = editedWhilePlanning(keeper, target, 1);
    const run = await load(lineups, { nowMs: LATER_MS });
    const kept = await world(files).keeper.start(server, user);
    expect(numberIn(kept.lineup!, target)).toBe(991);
    expect(numberIn(run.lineup, target)).toBe(991);
    expect(seen.reads).toBe(2);
    // The outdated plan was given up before its days were built and saved.
    expect(seen.saves).toBe(1);
    // And the refresh itself was stored, not only the change.
    expect(kept.lineup).toEqual(run.lineup);
  });

  it.each([
    ["while it plans", "read", 0],
    ["as it saves", "save", MAX_PLAN_ATTEMPTS],
  ] as const)(
    "fails the load and leaves the newest change when every attempt is overtaken %s",
    async (_name, when, saves) => {
      const { files, keeper } = world();
      const target = firstOn(await load(keeper)).id.value;
      const { lineups, seen } = editedWhilePlanning(keeper, target, 99, when);
      const result = await loadResult(lineups, { nowMs: LATER_MS });
      expect(result.kind).toBe("failure");
      expect(seen).toEqual({ reads: MAX_PLAN_ATTEMPTS, saves });
      const kept = await world(files).keeper.start(server, user);
      expect(numberIn(kept.lineup!, target)).toBe(990 + MAX_PLAN_ATTEMPTS);
    },
  );

  it("a refresh with no change in between plans once and saves", async () => {
    const { files, keeper } = world();
    const target = firstOn(await load(keeper)).id.value;
    const { lineups, seen } = editedWhilePlanning(keeper, target, 0);
    const save = jest.spyOn(keeper, "save");
    await load(lineups, { nowMs: LATER_MS });
    expect(seen.reads).toBe(1);
    expect(save).toHaveBeenCalledTimes(1);
    await expect(save.mock.results[0].value).resolves.toBe(true);
    expect((await world(files).keeper.start(server, user)).reason).toBe(
      "loaded",
    );
  });

  it("stores the lineup it plans, and the next start refreshes it to the same channels", async () => {
    const { files, keeper } = world();
    const first = await load(keeper);
    expect((await world(files).keeper.start(server, user)).reason).toBe(
      "loaded",
    );
    const next = await load(world(files).keeper, { nowMs: LATER_MS });
    expect(next.lineup.channels.map((c) => c.id.value)).toEqual(
      first.lineup.channels.map((c) => c.id.value),
    );
  });

  it("stores the switch the viewer changed at setup on the first lineup, and a finalised one takes it from the next day", async () => {
    const { files, keeper } = world();
    const first = await load(keeper, { useMyCollections: false });
    expect(first.lineup.useMyCollections).toBe(false);
    const kept = await world(files).keeper.start(server, user);
    expect(kept.lineup?.useMyCollections).toBe(false);

    // Back on at a later setup: the stored, finalised lineup keeps today's flag until its next boundary.
    const again = await load(world(files).keeper, {
      nowMs: LATER_MS,
      useMyCollections: true,
    });
    expect(again.lineup.useMyCollections).toBe(true);
    expect(again.lineup.curationBasis?.household).toBe(false);
    // A later start with no switch keeps the stored flag.
    const next = await load(world(files).keeper, { nowMs: LATER_MS });
    expect(next.lineup.useMyCollections).toBe(true);
  });

  it("migrates the v1 choices into the lineup's marks once: the next start does not read them, and keeps them", async () => {
    const { files, keeper } = world();
    const plain = await load(world().keeper);
    const target = firstOn(plain).id.value;
    const v1: ViewerChoices = [
      { id: target, state: "on", numberOverride: 991, optInConfirmed: false },
    ];
    let reads = 0;
    const migrated = await load(keeper, {
      choices: () => {
        reads += 1;
        return Promise.resolve(v1);
      },
    });
    expect(reads).toBe(1);
    const mark = migrated.lineup.channels.find((c) => c.id.value === target)!;
    expect(channelNumber(mark)).toBe(991);
    expect(mark.chosenByViewer).toBe(true);

    // The next run: the stored lineup governs, the v1 reader is not asked, and the number is still the viewer's.
    const next = await load(world(files).keeper, {
      nowMs: LATER_MS,
      choices: () => {
        reads += 1;
        return Promise.resolve([]);
      },
    });
    expect(reads).toBe(1);
    const kept = next.lineup.channels.find((c) => c.id.value === target)!;
    expect(channelNumber(kept)).toBe(991);
    expect(kept.chosenByViewer).toBe(true);
  });

  it("a file of a newer version is not written over, and the v1 choices still apply (nothing is wiped)", async () => {
    const { store, keeper } = world();
    const plain = await load(world().keeper);
    const target = firstOn(plain).id.value;
    const newer = `{"version":99,"serverId":"${server}"}`;
    await store.save(server, user, newer);
    const run = await load(keeper, {
      choices: () =>
        Promise.resolve([
          {
            id: target,
            state: "on",
            numberOverride: 991,
            optInConfirmed: false,
          },
        ]),
    });
    expect(
      channelNumber(run.lineup.channels.find((c) => c.id.value === target)!),
    ).toBe(991);
    expect(await store.load(server, user)).toEqual({
      kind: "present",
      text: newer,
    });
  });

  it("a stored file that does not read is set aside whole; the v1 choices apply and the new lineup carries them", async () => {
    const { store, keeper } = world();
    const plain = await load(world().keeper);
    const target = firstOn(plain).id.value;
    await store.save(server, user, "{broken");
    const run = await load(keeper, {
      choices: () =>
        Promise.resolve([
          {
            id: target,
            state: "on",
            numberOverride: 991,
            optInConfirmed: false,
          },
        ]),
    });
    expect(await store.asideCopies(server, user)).toEqual(["{broken"]);
    expect(
      channelNumber(run.lineup.channels.find((c) => c.id.value === target)!),
    ).toBe(991);
    expect((await keeper.start(server, user)).reason).toBe("loaded");
  });

  it("a file that fails to read is left alone and nothing is written; the choices apply", async () => {
    const { files, store, keeper } = world();
    await load(keeper);
    const before = await store.load(server, user);
    files.failRead = true;
    let reads = 0;
    await load(world(files).keeper, {
      choices: () => {
        reads += 1;
        return Promise.resolve([]);
      },
    });
    expect(reads).toBe(1);
    files.failRead = false;
    expect(await store.load(server, user)).toEqual(before);
  });

  it("a replan (the Channels screen's close) stores the lineup it makes", async () => {
    const { files, keeper } = world();
    const run = await load(keeper);
    const target = firstOn(run).id.value;
    await run.replanAsync(
      [
        {
          id: target,
          state: "on",
          numberOverride: 992,
          optInConfirmed: false,
        },
      ],
      NOW_MS,
    );
    // The save is paced and not awaited by the replan; the keeper runs one call at a time per account, so this start follows it.
    await keeper.start(server, user);
    const next = await world(files).keeper.start(server, user);
    const channel = next.lineup!.channels.find((c) => c.id.value === target)!;
    expect(channelNumber(channel)).toBe(992);
  });

  it("a channel built on one run is stored, and a replan of a run planned before it keeps it", async () => {
    const { files, keeper } = world();
    let source: ServerLineupSource | undefined;
    const earlier = await load(keeper, { onSource: (s) => (source = s) });
    const again = await source!.load({
      nowMs: NOW_MS,
      offsetMinutes: 0,
      clock: ticks(),
    });
    if (again.kind !== "ok") throw new Error("load failed");
    const later = again.value;
    const plan = createChannel({
      lineup: later.lineup,
      draft: {
        ...blankDraft(later.lineup, null, 7n),
        name: "Mine",
        sources: [{ kind: "genre", key: "Comedy", label: "Comedy" }],
      },
      origin: null,
      newId: "ab".repeat(16),
      pro: false,
    });
    if (plan.kind !== "edit") throw new Error(plan.reason.kind);
    const built = await later.build!(later.lineup, plan.edit, NOW_MS);
    expect(built.kind).toBe("saved");

    const replanned = await earlier.replanAsync([], NOW_MS, undefined, false);
    const kept = await world(files).keeper.start(server, user);
    for (const lineup of [replanned.lineup, kept.lineup!]) {
      expect(lineup.channels.map((c) => c.id.value)).toContain(plan.id.value);
    }
  });

  it("a snapshot with no items does not replace a stored lineup", async () => {
    const { store, keeper } = world();
    await load(keeper);
    const before = await store.load(server, user);
    const empty = await load(keeper, {
      selection: { kind: "chosen", ids: new Set<string>() },
    });
    expect(empty.counts.selectionEmpty).toBe(true);
    expect(await store.load(server, user)).toEqual(before);
  });

  it("a device with nowhere to keep it plans from nothing, as before", async () => {
    const run = await load(undefined as unknown as LineupKeeper);
    expect(run.lineup.channels.length).toBeGreaterThan(0);
  });
});

describe("the move marker reaches the plan and the kept days", () => {
  const nowMs = BigInt(MOVE_MARKER_FLOOR_MS) + 3n * 86_400_000n;

  it("moves a stored edited starter at the load", async () => {
    const { files, keeper } = world();
    const first = await load(keeper, { nowMs });
    const target = firstOn(first);
    const edited = {
      ...first.lineup,
      channels: first.lineup.channels.map((c) =>
        c.id.value === target.id.value
          ? copyLineupChannel(c, {
              source: starterSource({
                recipeKey: (c.source as { recipeKey: string }).recipeKey,
                edited: true,
                rules: rules("Mine", [genre("Drama")]),
              }),
            })
          : c,
      ),
    };
    const { meta } = await keeper.start(server, user);
    expect(await keeper.save(server, user, edited, meta)).toBe(true);
    const kv = slottedFileKeyValueStore(files);
    await kv.setItem(
      `${lineupFileKey(server, user)}.move7`,
      String(MOVE_MARKER_FLOOR_MS),
    );

    const next = await load(keeper, { nowMs });

    const moved = next.lineup.channels.find(
      (c) => c.id.value === target.id.value,
    )!;
    expect(
      (moved.source as { rules: { formatVersion: number } }).rules
        .formatVersion,
    ).toBe(7);
  });

  it("is part of what the kept days are filed under", async () => {
    const { keeper } = world();
    const { lineup } = await load(keeper, { nowMs });
    const inputs: string[] = [];
    const days = {
      keyOf: (of: { inputs: string }) => {
        inputs.push(of.inputs);
        return "key";
      },
      load: () => Promise.resolve(null),
      save: () => Promise.resolve(true),
    };
    for (const moveMarkerMs of [null, BigInt(MOVE_MARKER_FLOOR_MS)]) {
      await saveDays(
        days as unknown as StoredDays,
        { server, user, libraries: [], stamp: "1", moveMarkerMs },
        lineup,
        nowMs,
        [],
        {},
      );
    }
    expect(inputs[0]).not.toBe(inputs[1]);
  });
});
