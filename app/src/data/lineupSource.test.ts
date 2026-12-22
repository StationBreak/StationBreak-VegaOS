import { nothingBuilt } from "./lineupSource";

describe("nothingBuilt", () => {
  it.each([
    [{ selectionEmpty: false, listedLibraries: 2 }, null],
    [{ selectionEmpty: true, listedLibraries: 2 }, "selectionGone"],
    [{ selectionEmpty: false, listedLibraries: 0 }, "noneListed"],
    // A server that lists nothing is that, whatever was asked.
    [{ selectionEmpty: true, listedLibraries: 0 }, "noneListed"],
  ])("%j is %s", (counts, outcome) => {
    expect(nothingBuilt(counts)).toBe(outcome);
  });
});
