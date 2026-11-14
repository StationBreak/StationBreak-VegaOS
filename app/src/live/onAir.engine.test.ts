import { runEngine } from "../runEngine";
import { firstChannel, flipOrder, onAirAt, stepChannel } from "./onAir";
import { syntheticDescribe } from "./syntheticDescribe";

// The real engine on the synthetic library (no network): every number here comes from `Day.whatsOn`, not a fixture.
describe("on air, from a real engine run", () => {
  const nowMs = Date.UTC(2026, 10, 12, 20, 0, 0);
  const run = runEngine({
    librarySize: 1000,
    nowMs: BigInt(nowMs),
    offsetMinutes: 0,
    clock: () => 0,
  });
  const describe_ = syntheticDescribe(1000);

  it("has channels to flip, and every one is on air or off air without throwing", () => {
    const order = flipOrder(run.days);
    expect(order.length).toBeGreaterThan(1);
    expect(firstChannel(run.days)).toBe(order[0]);
    for (const n of order) {
      const air = onAirAt(run.days, n, nowMs);
      expect(air).not.toBeNull();
      if (air?.kind === "program") {
        expect(air.blockStartMs).toBeLessThanOrEqual(nowMs);
        expect(air.blockEndMs).toBeGreaterThan(nowMs);
        expect(air.offsetMs).toBeGreaterThanOrEqual(0);
        expect(describe_(air.itemId)).not.toBeNull();
      }
    }
  });

  it("flips round the whole lineup and back to where it started", () => {
    const order = flipOrder(run.days);
    let channel = order[0];
    for (let i = 0; i < order.length; i++) {
      channel = stepChannel(run.days, channel, "up") ?? -1;
    }
    expect(channel).toBe(order[0]);
  });

  it("a programme's offset grows with time inside its block", () => {
    const order = flipOrder(run.days);
    const found = order
      .map((n) => onAirAt(run.days, n, nowMs))
      .find((air) => air?.kind === "program");
    if (found === undefined || found.kind !== "program")
      throw new Error("no programme");
    const later = Math.min(found.blockEndMs - 1, nowMs + 1000);
    const air = onAirAt(run.days, found.channel, later);
    expect(air).toMatchObject({ kind: "program", itemId: found.itemId });
    if (air?.kind === "program") {
      expect(air.offsetMs - found.offsetMs).toBe(later - nowMs);
    }
  });
});
