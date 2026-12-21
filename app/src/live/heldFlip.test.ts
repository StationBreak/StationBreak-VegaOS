import { HeldFlip } from "./heldFlip";

describe("the pace of a held Up or Down (Fire's HeldFlip, #430)", () => {
  const make = () => new HeldFlip(400, 250);

  it("a repeat before the delay does not step", () => {
    const held = make();
    held.press(0);
    expect(held.repeatSteps(50)).toBe(false);
    expect(held.repeatSteps(399)).toBe(false);
  });

  it("the first step comes at the delay, then one every period, whatever rate the repeats come at", () => {
    const held = make();
    held.press(0);
    const stepsAt: number[] = [];
    // A remote repeating every 50 ms.
    for (let t = 50; t <= 1200; t += 50)
      if (held.repeatSteps(t)) stepsAt.push(t);
    expect(stepsAt).toEqual([400, 650, 900, 1150]);
  });

  it("a slower remote steps at each repeat once due (the measured 0.55 s then 0.2 s injector rhythm)", () => {
    const held = make();
    held.press(0);
    // 550 ms: the first grid point (400) has passed; 750: second (650); 950: third (900); 1150: fourth (1150).
    expect([550, 750, 950, 1150].map((t) => held.repeatSteps(t))).toEqual([
      true,
      true,
      true,
      true,
    ]);
  });

  it("at most one step per repeat: a gap does not step for every point it skipped", () => {
    const held = make();
    held.press(0);
    expect(held.repeatSteps(2000)).toBe(true);
    // The grid points up to 2000 are all spent by that one step.
    expect(held.repeatSteps(2100)).toBe(false);
    expect(held.repeatSteps(2150)).toBe(true);
  });

  it("a repeat with no press before it never steps; a new press starts the grid again", () => {
    const held = make();
    expect(held.repeatSteps(5000)).toBe(false);
    held.press(10_000);
    expect(held.repeatSteps(10_100)).toBe(false);
    expect(held.repeatSteps(10_400)).toBe(true);
    held.press(20_000);
    expect(held.repeatSteps(20_400)).toBe(true);
  });

  it("a zero period is read as 1 ms, not a divide by zero", () => {
    const held = new HeldFlip(0, 0);
    held.press(0);
    expect(held.repeatSteps(3)).toBe(true);
  });
});
