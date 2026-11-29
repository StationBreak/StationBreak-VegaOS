// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { CollectionNames, type RuleSnapshot } from "../../../model/types";
import { SERVER, USER } from "../../../testing/catalogFixtures";
import { nextDayStart } from "../../../testing/plannerFixtures";
import { stableHash } from "../../../testing/stableHash";
import { syntheticSnapshot } from "../../../testing/syntheticSnapshot";
import { StepsCancelled } from "../../stepping";
import { LineupPlanner } from "../lineupPlanner";
import { StarterCatalog } from "../starterCatalog";

// The planner's first choice is written once as steps (a pause between the recipes' pools, the lanes of the selection in
// chunks); `plan` drives them to the end, `planAsync` paces them. The result must be what the planner gave before it was made
// steppable, captured from commit 8dc5fbe (sync plan of a synthetic library, then a refresh of it), and must not depend on
// how the steps are driven.

const FROZEN = {
  600: "7aac06bfa1b6d9eb:154704",
  1500: "aff079718e873a22:154696",
} as const;

const NAMES = new CollectionNames(new Map());
const NOW = 1n;

const everyStep = () => {
  let t = 0;
  return {
    pause: () => Promise.resolve(),
    now: () => (t += 100),
  };
};

function planSync(snap: RuleSnapshot) {
  return LineupPlanner.plan(
    null,
    SERVER,
    USER,
    0,
    snap,
    NAMES,
    NOW,
    nextDayStart(NOW),
  );
}

function planPaced(snap: RuleSnapshot, options = everyStep()) {
  return LineupPlanner.planAsync(
    null,
    SERVER,
    USER,
    0,
    snap,
    NAMES,
    NOW,
    nextDayStart(NOW),
    {},
    options,
  );
}

describe.each([600, 1500] as const)("the planner on a %i-item library", (n) => {
  const snap = syntheticSnapshot(n);

  it("sync plan gives what it gave before it was made steppable (frozen fixture), and finalises", () => {
    const first = planSync(snap);
    expect(first.finalised).toBe(true);
    expect(stableHash(first)).toBe(FROZEN[n]);
    // A refresh of it (the sync path the app does not step yet) is unchanged too.
    const refreshed = LineupPlanner.plan(
      first,
      SERVER,
      USER,
      0,
      snap,
      NAMES,
      2n,
      nextDayStart(2n),
    );
    expect(stableHash(refreshed)).toBe(FROZEN[n]);
  });

  it("the paced plan gives the same (frozen fixture)", async () => {
    expect(stableHash(await planPaced(snap))).toBe(FROZEN[n]);
  });
});

describe("planAsync", () => {
  const snap = syntheticSnapshot(1500);

  it("pauses at least once per recipe pool it evaluates", async () => {
    let pauses = 0;
    const options = everyStep();
    await planPaced(snap, {
      ...options,
      pause: () => {
        pauses += 1;
        return Promise.resolve();
      },
    });
    const pools = StarterCatalog.recipes.filter((r) => !r.optIn).length;
    expect(pauses).toBeGreaterThanOrEqual(pools);
  });

  it("is cancelled at its next step: StepsCancelled, and exactly the pauses made", async () => {
    let live = true;
    let pauses = 0;
    await expect(
      LineupPlanner.planAsync(
        null,
        SERVER,
        USER,
        0,
        snap,
        NAMES,
        NOW,
        nextDayStart(NOW),
        {},
        {
          pause: () => {
            pauses += 1;
            if (pauses === 3) live = false;
            return Promise.resolve();
          },
          now: everyStep().now,
          isLive: () => live,
        },
      ),
    ).rejects.toBeInstanceOf(StepsCancelled);
    expect(pauses).toBe(3);
    // Nothing is left behind: the next plan is the frozen one.
    expect(stableHash(await planPaced(snap))).toBe(FROZEN[1500]);
  });

  it("two plans running at once on the same snapshot both give the frozen lineup", async () => {
    const real = () => ({
      pause: () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
      now: everyStep().now,
    });
    const [a, b] = await Promise.all([
      planPaced(snap, real()),
      planPaced(snap, real()),
    ]);
    expect(stableHash(a)).toBe(FROZEN[1500]);
    expect(stableHash(b)).toBe(FROZEN[1500]);
  });

  it("only reads its inputs: a deep-frozen snapshot plans the frozen lineup, sync and paced", async () => {
    const frozen = syntheticSnapshot(1500);
    const deepFreeze = (v: unknown): void => {
      if (typeof v !== "object" || v === null || Object.isFrozen(v)) return;
      Object.freeze(v);
      for (const x of Object.values(v)) deepFreeze(x);
      if (v instanceof Map) for (const x of v.values()) deepFreeze(x);
      if (v instanceof Set) for (const x of v.values()) deepFreeze(x);
    };
    deepFreeze(frozen);
    expect(stableHash(planSync(frozen))).toBe(FROZEN[1500]);
    expect(stableHash(await planPaced(frozen))).toBe(FROZEN[1500]);
  });

  it("the widest slice between two yields reads the snapshot's items about once (one pool's pass), not all pools'", async () => {
    let reads = 0;
    const counted = {
      ...snap,
      items: new Proxy(snap.items as unknown[], {
        get(target, prop, receiver) {
          if (typeof prop === "string" && /^\d+$/.test(prop)) reads += 1;
          return Reflect.get(target, prop, receiver) as unknown;
        },
      }) as unknown as RuleSnapshot["items"],
    };
    let widest = 0;
    let last = 0;
    await LineupPlanner.planAsync(
      null,
      SERVER,
      USER,
      0,
      counted,
      NAMES,
      NOW,
      nextDayStart(NOW),
      {},
      {
        pause: () => {
          widest = Math.max(widest, reads - last);
          last = reads;
          return Promise.resolve();
        },
        now: everyStep().now,
      },
    );
    widest = Math.max(widest, reads - last);
    // One pool passes over every item (plus the chunked title build of the selection): a small multiple, never the ~100
    // passes of the whole planner.
    expect(reads).toBeGreaterThan(snap.items.length * 20);
    expect(widest).toBeLessThanOrEqual(snap.items.length * 3);
  });
});
