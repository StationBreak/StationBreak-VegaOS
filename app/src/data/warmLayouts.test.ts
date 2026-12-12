import type { ChannelDay } from "@stationbreak/core/src/engine/lineup/channelDays";
import { isStepsCancelled } from "@stationbreak/core/src/engine/stepping";
import { warmLayouts } from "./plan";

// The restored days lay themselves out on first use; `warmLayouts` does it behind the screen, a channel at a time.

function lazyDays(count: number, laid: number[]): ChannelDay[] {
  return Array.from({ length: count }, (_, i) => ({
    get day() {
      laid.push(i);
      return {};
    },
  })) as unknown as ChannelDay[];
}

describe("warmLayouts", () => {
  it("lays every day out once, in order, with a pause after each when the budget is spent", async () => {
    const laid: number[] = [];
    let pauses = 0;
    await warmLayouts(lazyDays(5, laid), {
      pause: () => {
        pauses += 1;
        return Promise.resolve();
      },
      now: (() => {
        let t = 0;
        return () => (t += 100);
      })(),
    });
    expect(laid).toEqual([0, 1, 2, 3, 4]);
    expect(pauses).toBeGreaterThanOrEqual(4);
  });

  it("stops at the next channel when the screen is gone", async () => {
    const laid: number[] = [];
    let live = true;
    const done = warmLayouts(lazyDays(5, laid), {
      pause: () => {
        live = false;
        return Promise.resolve();
      },
      now: (() => {
        let t = 0;
        return () => (t += 100);
      })(),
      isLive: () => live,
    });
    const error = await done.then(
      () => null,
      (e: unknown) => e,
    );
    expect(isStepsCancelled(error)).toBe(true);
    expect(laid.length).toBeLessThan(5);
  });
});
