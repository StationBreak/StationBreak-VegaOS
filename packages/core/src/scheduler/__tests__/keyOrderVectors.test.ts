import { loadVectorFile } from "../../testing/vectors";
import {
  arr,
  canonical,
  capsOf,
  filmMapOf,
  keyOrderItemOf,
  num,
  obj,
  str,
  weightsOf,
  type J,
} from "../../testing/dayCases";
import { FilmCollections, type ScheduleItem } from "../../model/types";
import type { SchedulerSettings } from "../../model/schedule";
import { TITLE_WEIGHTS_NONE } from "../../model/schedule";
import { seedN as epochSeedN } from "../epochs";
import {
  chronological,
  inOrder,
  orderingGroups,
  randomInOrderTurns,
  rotationTurns,
  shuffle,
  shuffleKey,
} from "../orderings";
import { groupCap, groupId, groupKind, groupRulesOf } from "../groupRules";
import { cappedShuffle } from "../playOrders";
import { form } from "../runs";
import { curatedRuns, WalkStep } from "../curatedWalk";

/** A 64-bit vector value is an object with a `dec` string. */
const u64 = (v: unknown): bigint => BigInt(str((v as J).dec));
const ids = (items: readonly ScheduleItem[]): string[] =>
  items.map((i) => i.id as string);
const strings = (v: unknown): string[] => v as string[];
const show = (v: unknown): string =>
  JSON.stringify(v, (_k, x: unknown) => (typeof x === "bigint" ? `${x}n` : x));
const MS_HOUR = 3_600_000n;

function vectors(file: string): J[] {
  return loadVectorFile<{ vectors: J[] }>(file).vectors;
}

function runner(
  failures: string[],
): (name: string, what: string, expected: unknown, actual: unknown) => void {
  return (name, what, expected, actual) => {
    if (show(expected) !== show(actual)) {
      failures.push(
        `[${name}] ${what}: reference ${show(expected)}, TypeScript ${show(actual)}`,
      );
    }
  };
}

function poolOf(c: J): ScheduleItem[] {
  return arr(c, "items").map(keyOrderItemOf);
}

function expectedRuns(c: J): string[][] {
  return (c.runs as string[][]).map((r) => [...r]);
}

describe("key-order.json", () => {
  const all = vectors("key-order.json");

  test("has the cases", () => {
    expect(all.length).toBe(52);
    expect(new Set(all.map((c) => str(c.mode)))).toEqual(
      new Set(["shuffle", "chronological", "randomInOrder"]),
    );
  });

  test("shuffle keys and order, chronological order, randomInOrder groups, keys, walk and runs", () => {
    const failures: string[] = [];
    const eq = runner(failures);
    for (const c of all) {
      const name = str(c.name);
      const pool = poolOf(c);
      if (c.mode === "shuffle") {
        const seedN = u64(c.seedN);
        for (const key of arr(c, "keys")) {
          eq(
            name,
            `key of ${str(key.id)}`,
            u64(key.key),
            shuffleKey(seedN, canonical(str(key.id))),
          );
        }
        eq(name, "order", strings(c.order), ids(shuffle(pool, seedN)));
      } else if (c.mode === "chronological") {
        eq(name, "order", strings(c.order), ids(chronological(pool)));
      } else {
        const seed = u64(c.seed);
        const groups = orderingGroups(pool, seed);
        const expected = arr(c, "groups");
        eq(
          name,
          "groups",
          expected.map((g) => str(g.groupId)),
          groups.map((g) => g.groupId as string),
        );
        expected.forEach((want, i) => {
          if (i >= groups.length) return;
          eq(name, `key of ${str(want.groupId)}`, u64(want.key), groups[i].key);
          eq(
            name,
            `items of ${str(want.groupId)}`,
            strings(want.itemIds),
            ids(groups[i].items),
          );
        });
        const turns = randomInOrderTurns(
          pool,
          seed,
          Number(str(c.blockLength)),
        );
        eq(name, "order", strings(c.order), ids(turns.flat()));
        eq(name, "turns", expectedRuns(c), turns.map(ids));
      }
    }
    expect(failures).toEqual([]);
  });
});

describe("key-order-v2.json", () => {
  const all = vectors("key-order-v2.json");

  test("has the cases", () => {
    expect(all.length).toBe(47);
    expect(new Set(all.map((c) => str(c.mode)))).toEqual(
      new Set(["rotation", "shuffle", "inOrder"]),
    );
  });

  test("rotation, capped shuffle and in order", () => {
    const failures: string[] = [];
    const eq = runner(failures);
    for (const c of all) {
      const name = str(c.name);
      const pool = poolOf(c);
      const rules = groupRulesOf(filmMapOf(c), TITLE_WEIGHTS_NONE);
      const blockLength = Number(str(c.blockLength));
      if (c.mode === "rotation") {
        const seed = u64(c.seed);
        const caps = capsOf(obj(c, "caps"));
        const groups = orderingGroups(pool, seed, rules);
        const expected = arr(c, "groups");
        eq(
          name,
          "groups",
          expected.map((g) => str(g.groupId)),
          groups.map((g) => g.groupId as string),
        );
        expected.forEach((want, i) => {
          if (i >= groups.length) return;
          eq(name, `key of ${str(want.groupId)}`, u64(want.key), groups[i].key);
          eq(
            name,
            `items of ${str(want.groupId)}`,
            strings(want.itemIds),
            ids(groups[i].items),
          );
          eq(
            name,
            `cap of ${str(want.groupId)}`,
            Number(str(want.cap)),
            groupCap(rules, groups[i].items[0], caps),
          );
        });
        const epochMs =
          BigInt(c.epochHours === undefined ? 24 : Number(str(c.epochHours))) *
          MS_HOUR;
        const turns = rotationTurns(pool, seed, caps, rules, epochMs);
        eq(name, "order", strings(c.order), ids(turns.flat()));
        eq(name, "turns", expectedRuns(c), turns.map(ids));
      } else if (c.mode === "shuffle") {
        const seedN = u64(c.seedN);
        eq(name, "seed_n", seedN, epochSeedN(u64(c.seed), BigInt(str(c.n))));
        const caps = capsOf(obj(c, "caps"));
        for (const key of arr(c, "keys")) {
          eq(
            name,
            `key of ${str(key.id)}`,
            u64(key.key),
            shuffleKey(seedN, canonical(str(key.id))),
          );
        }
        const shuffled = shuffle(pool, seedN);
        eq(name, "shuffle order", strings(c.shuffleOrder), ids(shuffled));
        for (const group of arr(c, "groups")) {
          const members = shuffled.filter(
            (i) => groupId(rules, i) === group.groupId,
          );
          eq(
            name,
            `items of ${str(group.groupId)}`,
            strings(group.itemIds),
            ids(members),
          );
          eq(
            name,
            `cap of ${str(group.groupId)}`,
            Number(str(group.cap)),
            groupCap(rules, members[0], caps),
          );
        }
        const order = cappedShuffle(pool, seedN, caps, rules);
        eq(name, "order", strings(c.order), ids(order));
        eq(
          name,
          "runs",
          expectedRuns(c),
          form(order, blockLength).map((r) => ids(r.items)),
        );
      } else {
        const order = inOrder(pool);
        eq(name, "order", strings(c.order), ids(order));
        eq(
          name,
          "groups, one after another",
          arr(c, "groups").flatMap((g) => strings(g.itemIds)),
          ids(order),
        );
        eq(
          name,
          "runs",
          expectedRuns(c),
          form(order, blockLength).map((r) => ids(r.items)),
        );
      }
    }
    expect(failures).toEqual([]);
  });
});

describe("key-order-v3.json (the curated walk)", () => {
  const all = vectors("key-order-v3.json");

  test("has the cases", () => {
    expect(all.length).toBe(21);
    expect(new Set(all.map((c) => str(c.name))).size).toBe(21);
  });

  test("every case agrees with the reference, step by step", () => {
    const failures: string[] = [];
    const eq = runner(failures);
    const kindName = {
      Series: "series",
      Collection: "franchise",
      Single: "single",
    } as const;
    for (const c of all) {
      const name = str(c.name);
      const seedN = u64(c.seedN);
      eq(name, "seed_n", seedN, epochSeedN(u64(c.seed), BigInt(str(c.n))));
      const pool = poolOf(c);
      const weights = weightsOf({ weights: obj(c, "weights") });
      const rules = groupRulesOf(
        filmMapOf({ franchises: c.franchises }),
        weights,
      );
      const members = new Map<string, ScheduleItem[]>();
      for (const item of pool) {
        const id = groupId(rules, item) as string;
        members.set(id, [...(members.get(id) ?? []), item]);
      }
      const groups = arr(c, "groups");
      eq(
        name,
        "group IDs",
        groups.map((g) => str(g.groupId)),
        [...members.keys()].sort(),
      );
      for (const group of groups) {
        const id = str(group.groupId);
        const items = members.get(id) ?? [];
        const key = shuffleKey(seedN, canonical(id));
        eq(name, `key of ${id}`, u64(group.key), key);
        eq(name, `size of ${id}`, Number(str(group.size)), items.length);
        eq(
          name,
          `startIndex of ${id}`,
          Number(str(group.startIndex)),
          Number(key % BigInt(items.length)),
        );
        eq(
          name,
          `weight of ${id}`,
          Number(str(group.weight)),
          Math.max(
            ...items.map((i) => weights.byTitle.get(i.seriesId ?? i.id) ?? 1),
          ),
        );
        eq(
          name,
          `kind of ${id}`,
          str(group.kind),
          kindName[groupKind(rules, items[0])],
        );
      }
      const settings: SchedulerSettings = {
        orderingMode: "curated",
        seed: 1n,
        blockLength: 1,
        alignToGrid: c.alignToGrid === true || c.alignToGrid === "true",
        gridMinutes: Number(str(c.gridMinutes)),
        epochHours: 24,
        utcOffsetMinutes: 0,
        startMinuteOfDay: 360,
        graceHours: 6,
        minRuntimeMs: 60_000n,
        caps: null,
        runtimeFilter: null,
        leftover: "Gather",
        curatedPolicy: "PerDay",
        curated: {
          repeatGapMs: BigInt(str(c.repeatGapMs)),
          pairUpToMs: BigInt(str(c.pairUpToMs)),
        },
      };
      const steps: WalkStep[] = [];
      const runs = curatedRuns(pool, seedN, rules, settings, (s) =>
        steps.push(s),
      );
      const runIds = runs.map((r) => ids(r.items));
      eq(name, "runs", expectedRuns(c), runIds);
      eq(name, "order", strings(c.order), runIds.flat());
      const walk = arr(c, "walk");
      eq(name, "walk length", walk.length, steps.length);
      walk.forEach((want, at) => {
        const got = steps[at];
        if (got === undefined) return;
        const label = `walk step ${at}`;
        eq(name, `${label}, clock`, BigInt(str(want.clock)), got.clock);
        eq(
          name,
          `${label}, ready`,
          strings(want.ready).sort(),
          got.ready.map((r) => r as string).sort(),
        );
        eq(
          name,
          `${label}, relaxed`,
          want.relaxed === true || want.relaxed === "true",
          got.relaxed,
        );
        eq(name, `${label}, chosen`, str(want.chosen), got.chosen);
        eq(
          name,
          `${label}, run`,
          strings(want.run),
          got.run.map((r) => r as string),
        );
        eq(name, `${label}, slot`, BigInt(str(want.slot)), got.slotMs);
        eq(
          name,
          `${label}, pass before`,
          BigInt(str(want.passBefore)),
          got.passBefore,
        );
        eq(
          name,
          `${label}, pass after`,
          BigInt(str(want.passAfter)),
          got.passAfter,
        );
      });
    }
    expect(failures).toEqual([]);
  });
});

// Keep the imports that only some modes use referenced, so a missing export fails here, not silently.
void FilmCollections;
void num;
