// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { PASS_ORIGIN, PASS_TAG, passPlan, period } from "../curatedPasses";
import {
  fairGapMs,
  formRuns,
  membersOf,
  sortGroup,
  type WalkStep,
} from "../curatedWalk";
import { buildDay, buildWindowedDay } from "../day";
import { layoutTail } from "../dayTail";
import { seedN as epochSeedN } from "../epochs";
import { dayPool, build as buildEpochPool } from "../epochPool";
import { groupKind, groupRulesOf } from "../groupRules";
import { shuffleKey } from "../orderings";
import { mulHigh } from "../../primitives/mulHigh";
import { fnv1a64 } from "../../primitives/fnv1a64";
import {
  arr,
  blockOf,
  canonical,
  failuresOf,
  filmMapOf,
  itemOf,
  keepsOf,
  keyOrderItemOf,
  num,
  obj,
  settingsOf,
  str,
  tilingFailures,
  weightsOf,
  type J,
} from "../../testing/dayCases";
import {
  testSettings,
  noFilms,
  noWeights,
} from "../../testing/schedulerSupport";
import { loadVectorFile } from "../../testing/vectors";

// Ported from LineupV6VectorsTest.kt, RepairTailV6VectorsTest.kt and KeyOrderPassVectorsTest.kt: the rules format 6
// vectors (curated passes) and the format 7 ones (the fair walk). A case is never changed to suit the code; a disagreement is reported with the case's name.

const u64 = (v: unknown): bigint => BigInt(str((v as J).dec));
const show = (v: unknown): string =>
  JSON.stringify(v, (_k, x: unknown) => (typeof x === "bigint" ? `${x}n` : x));

function check(failures: string[], name: string) {
  return (what: string, expected: unknown, actual: unknown): void => {
    if (show(expected) !== show(actual)) {
      failures.push(
        `[${name}] ${what}: reference ${show(expected)}, TypeScript ${show(actual)}`,
      );
    }
  };
}

const idRuns = (runs: readonly { items: readonly { id: string }[] }[]) =>
  runs.map((r) => r.items.map((i) => i.id));

describe("whole days: lineup-v6.json", () => {
  const file = loadVectorFile<J>("lineup-v6.json");
  const cases = arr(file, "cases");

  test("has both sides of the threshold", () => {
    const passes = cases.map((c) => obj(c, "plan").passes);
    expect(passes).toContain(true);
    expect(passes).toContain(false);
    expect(cases.every((c) => obj(c, "settings").formatVersion === 6)).toBe(
      true,
    );
  });

  test("every case agrees with the reference", () => {
    expect(cases.flatMap((c) => failuresOf(c))).toEqual([]);
  });

  test("every day tiles its epoch", () => {
    expect(tilingFailures(cases)).toEqual([]);
  });

  test("every case has the pass geometry of the reference", () => {
    const failures: string[] = [];
    for (const c of cases) {
      const eq = check(failures, str(c.name));
      const raw = obj(c, "settings");
      const settings = settingsOf(raw);
      const n = BigInt(str(c.n));
      const keeps = keepsOf(raw);
      const items = arr(c, "items").map(itemOf);
      const pool = dayPool(buildEpochPool(settings, items, n), n, keeps);
      const groups = groupRulesOf(filmMapOf(raw), weightsOf(raw));
      const plan = passPlan(settings, pool, n, groups, keeps);
      const want = obj(c, "plan");
      eq("passes", want.passes, plan !== null);
      if (plan === null) continue;
      const k = n - PASS_ORIGIN;
      const p = plan.periodEpochs;
      eq("length", BigInt(str(want.length)), plan.length);
      eq("rung", BigInt(str(want.rung)), plan.rung);
      eq("periodEpochs", BigInt(str(want.periodEpochs)), p);
      eq("k", BigInt(str(want.k)), k);
      eq("pass", BigInt(str(want.pass)), plan.pass);
      eq("day", BigInt(str(want.day)), ((k % p) + p) % p);
      eq("pos", BigInt(str(want.pos)), plan.pos);
      eq("startRun", Number(want.startRun), plan.startRun);
      eq(
        "passSeed",
        u64(want.passSeed),
        epochSeedN(settings.seed ^ PASS_TAG, plan.pass),
      );
    }
    expect(failures).toEqual([]);
  });

  test("the ladder gives the period of every rung", () => {
    const rows = arr(file, "ladder");
    expect(rows.length).toBeGreaterThan(100);
    for (const row of rows) {
      expect(period(BigInt(str(row.rungMs)), BigInt(str(row.epochMs)))).toBe(
        BigInt(str(row.periodEpochs)),
      );
    }
  });

  test("the tag and the origin are the format's", () => {
    const tag = obj(file, "tag");
    const bytes = new TextEncoder().encode(str(tag.string));
    expect(fnv1a64(bytes)).toBe(u64(tag.fnv1a64));
    expect(PASS_TAG).toBe(u64(tag.fnv1a64));
    expect(PASS_ORIGIN).toBe(BigInt(String(file.origin)));
  });

  test("a curated day of 2^24 items or more is an input error", () => {
    const settings = settingsOf(obj(cases[0], "settings"));
    for (const error of arr(file, "inputErrors")) {
      // The limit is on the list as given, before any item is read.
      const items = new Array(Number(error.itemCount));
      expect(() =>
        buildDay(settings, items, PASS_ORIGIN, noFilms(), noWeights()),
      ).toThrow(RangeError);
    }
  });
});

describe("tails: repair-tail-v6.json", () => {
  const cases = arr(loadVectorFile<J>("repair-tail-v6.json"), "cases");

  test("every tail agrees with the reference", () => {
    const failures: string[] = [];
    expect(cases.length).toBeGreaterThan(0);
    for (const c of cases) {
      const eq = check(failures, str(c.name));
      const raw = obj(c, "settings");
      const settings = settingsOf(raw);
      const pool = arr(c, "pool").map(itemOf);
      const n = BigInt(str(c.n));
      const byId = new Map(pool.map((item) => [item.id, item]));
      const past = arr(c, "pastAirings").map((p) => ({
        item: byId.get(canonical(str(p.itemId)))!,
        endMs: BigInt(str(p.endMs)),
      }));
      const expected = arr(c, "blocks").map(blockOf);
      const tail = layoutTail(
        settings,
        pool,
        n,
        filmMapOf(raw),
        weightsOf(raw),
        BigInt(str(c.fromMs)),
        new Set((c.aired as string[]).map(canonical)),
        past,
        keepsOf(raw),
      );
      eq("blocks", expected, tail);
      if (c.sameAsDay === true) {
        const day = buildWindowedDay(
          settings,
          pool,
          n,
          filmMapOf(raw),
          weightsOf(raw),
          keepsOf(raw),
        );
        eq("a tail from the day start is the day", expected, day.blocks);
      }
    }
    expect(failures).toEqual([]);
  });
});

describe.each([
  ["key-order-v6.json", "Passes"],
  ["key-order-v7.json", "PassesFair"],
] as const)("%s", (name, policy) => {
  const file = loadVectorFile<J>(name);
  const fair = policy === "PassesFair";

  test("mulHigh is the high half of the exact product", () => {
    const pairs = arr(file, "mulHigh");
    expect(pairs.length).toBeGreaterThanOrEqual(10);
    for (const pair of pairs) {
      expect(mulHigh(u64(pair.a), u64(pair.b))).toBe(u64(pair.high));
    }
  });

  test("every case agrees with the reference, group by group and step by step", () => {
    const failures: string[] = [];
    const cases = arr(file, "vectors");
    expect(cases.length).toBeGreaterThanOrEqual(4);
    for (const c of cases) {
      const eq = check(failures, str(c.name));
      const seed = u64(c.seed);
      const n = BigInt(str(c.n));
      const settings = testSettings({
        orderingMode: "curated",
        seed,
        alignToGrid: String(c.alignToGrid) === "true",
        gridMinutes: Number(str(c.gridMinutes)),
        epochHours: Number(str(c.epochHours)),
        repeatGapMs: BigInt(str(c.repeatGapMs)),
        pairUpToMs: BigInt(str(c.pairUpToMs)),
        curatedPolicy: policy,
      });
      const pool = arr(c, "items").map(keyOrderItemOf);
      const rules = groupRulesOf(
        filmMapOf({ franchises: c.franchises }),
        weightsOf({ weights: obj(c, "weights") }),
      );
      const steps: WalkStep[] = [];
      const plan = passPlan(
        settings,
        pool,
        n,
        rules,
        keepsOf({ keeps: c.keeps }),
        (s) => steps.push(s),
      );
      eq("passes", true, plan !== null);
      if (plan === null) continue;
      const want = obj(c, "pass");
      eq("p", BigInt(str(want.p)), plan.pass);
      eq("P", BigInt(str(want.periodEpochs)), plan.periodEpochs);
      eq("L", BigInt(str(want.length)), plan.length);
      eq("Lr", BigInt(str(want.rung)), plan.rung);
      eq("pos", BigInt(str(want.pos)), plan.pos);
      eq("startRun", num(want.startRun), plan.startRun);
      const passSeed = epochSeedN(seed ^ PASS_TAG, plan.pass);
      eq("passSeed", u64(want.passSeed), passSeed);
      const members = membersOf(pool, rules);
      const groups = arr(c, "groups");
      eq(
        "group IDs",
        groups.map((g) => str(g.groupId)),
        [...members.keys()].sort(),
      );
      const built = new Map(plan.groups.map((g) => [g.id as string, g]));
      for (const group of groups) {
        const id = canonical(str(group.groupId));
        const items = members.get(id)!;
        const kind = groupKind(rules, items[0]);
        sortGroup(items, kind);
        const runs = formRuns(
          items,
          kind === "Series",
          settings.curated!.pairUpToMs,
        );
        const walkGroup = built.get(id)!;
        const key = shuffleKey(passSeed, id);
        eq(`key of ${id}`, u64(group.key), key);
        eq(`key of ${id} in the walk`, key, walkGroup.key);
        eq(`weight of ${id}`, num(group.weight), walkGroup.weight);
        eq(`runCount of ${id}`, num(group.runCount), runs.length);
        eq(`runs of ${id}`, group.runs, idRuns(runs));
        eq(
          `start of ${id}`,
          Number(str(group.start)),
          Number(mulHigh(key, BigInt(runs.length))),
        );
        eq(`rotated runs of ${id}`, group.rotated, idRuns(walkGroup.fixed!));
        if (fair) {
          eq(`jitter of ${id}`, BigInt(str(group.jitter)), key % 5_400_000n);
          eq(`units of ${id}`, num(group.units), walkGroup.units);
          const gap = fairGapMs(
            walkGroup.units,
            plan.length,
            settings.curated!.repeatGapMs,
          );
          eq(`gap of ${id}`, BigInt(str(group.gapMs)), gap);
        }
      }
      eq("cycle", c.cycle, idRuns(plan.cycle));
      const walk = arr(c, "walk");
      eq("walk length", walk.length, steps.length);
      walk.forEach((step, at) => {
        const got = steps[at];
        if (got === undefined) return;
        const label = `walk step ${at}`;
        eq(`${label}, clock`, BigInt(str(step.clock)), got.clock);
        eq(`${label}, ready`, step.ready, [...got.ready].sort());
        eq(`${label}, relaxed`, String(step.relaxed), String(got.relaxed));
        eq(`${label}, chosen`, str(step.chosen), got.chosen);
        eq(`${label}, run`, step.run, got.run);
        eq(`${label}, slot`, BigInt(str(step.slot)), got.slotMs);
        eq(
          `${label}, pass before`,
          BigInt(str(step.passBefore)),
          got.passBefore,
        );
        eq(`${label}, pass after`, BigInt(str(step.passAfter)), got.passAfter);
      });
    }
    expect(failures).toEqual([]);
  });
});
