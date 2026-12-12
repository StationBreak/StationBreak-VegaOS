import { STEP_COUNT, stepMarker } from "./stepMarker";

describe("the first-run step marker", () => {
  it("reads as Fire's step_marker over a flow of three", () => {
    expect(STEP_COUNT).toBe(3);
    expect(stepMarker(1)).toBe("Step 1 of 3");
    expect(stepMarker(3)).toBe("Step 3 of 3");
  });
});
