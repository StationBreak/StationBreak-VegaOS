import { forgetViewerState } from "./deviceLineups";

describe("forgetViewerState (Reset channels where the stored lineup cannot be written)", () => {
  it("forgets the choices on a device that keeps no lineup", async () => {
    const forget = jest.fn(async () => true);
    expect(await forgetViewerState(forget, null)).toBe(true);
    expect(forget).toHaveBeenCalledTimes(1);
  });

  it("is refused, and removes nothing, on a device that keeps one", async () => {
    const forget = jest.fn(async () => true);
    expect(await forgetViewerState(forget, { start: jest.fn() })).toBe(false);
    expect(forget).not.toHaveBeenCalled();
  });
});
