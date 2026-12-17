import {
  actionsOf,
  buttonsOf,
  focusedOf,
  moveFocus,
  ACTION_WORDS,
} from "./actionsRow";

describe("the Select banner's buttons (Fire ActionsRow, without Info and the chips)", () => {
  it("shows Live only while behind and Last only with a previous channel, Live first", () => {
    expect(actionsOf(false, false)).toEqual([]);
    expect(actionsOf(false, true)).toEqual(["last"]);
    expect(actionsOf(true, false)).toEqual(["live"]);
    expect(actionsOf(true, true)).toEqual(["live", "last"]);
  });

  it("uses Fire's words", () => {
    expect(ACTION_WORDS).toEqual({ live: "Live", last: "Last" });
  });

  it("the focus is the chosen button while shown, else the first (Live went)", () => {
    expect(focusedOf(["live", "last"], "last")).toBe("last");
    expect(focusedOf(["last"], "live")).toBe("last");
    expect(focusedOf([], "live")).toBeNull();
  });

  it("Left and Right move one button and stop at the ends", () => {
    const both = ["live", "last"] as const;
    expect(moveFocus(both, "live", "right")).toBe("last");
    expect(moveFocus(both, "last", "right")).toBe("last");
    expect(moveFocus(both, "last", "left")).toBe("live");
    expect(moveFocus(both, "live", "left")).toBe("live");
    expect(moveFocus(["last"], "last", "right")).toBe("last");
    expect(moveFocus([], "live", "right")).toBeNull();
  });

  it("draws nothing without a row, and marks the focused button", () => {
    expect(buttonsOf(true, null)).toBeNull();
    expect(buttonsOf(true, { hasLast: true, focus: "last" })).toEqual([
      { key: "live", focused: false },
      { key: "last", focused: true },
    ]);
    // Live went while it had the focus: the first remaining button has it.
    expect(buttonsOf(false, { hasLast: true, focus: "live" })).toEqual([
      { key: "last", focused: true },
    ]);
  });
});
