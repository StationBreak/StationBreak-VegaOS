import { leavingSignsOut } from "./leave";

describe("leaving a lineup screen", () => {
  it("signs out of a server load, finished or failed", () => {
    expect(leavingSignsOut("server")).toBe(true);
  });
  it("does not sign out of demo data", () => {
    expect(leavingSignsOut("synthetic")).toBe(false);
  });
});
