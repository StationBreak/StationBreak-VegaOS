// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Fire's `WrapHoldTest`.

import { WrapHold } from "./wrapHold";

describe("WrapHold", () => {
  const held = () => {
    const hold = new WrapHold();
    return {
      wrap: (atMs: number, repeat = true) => hold.allows(true, repeat, atMs),
      plain: (atMs: number) => hold.allows(false, true, atMs),
    };
  };

  it("lets a press wrap at once", () => {
    expect(held().wrap(1000, false)).toBe(true);
  });

  it("makes a held repeat wait 400 ms from the first one that met the end", () => {
    const { wrap } = held();
    expect([wrap(1000), wrap(1399), wrap(1400)]).toEqual([false, false, true]);
  });

  it("waits again at the next wrap", () => {
    const { wrap } = held();
    wrap(0);
    expect([wrap(400), wrap(430), wrap(830)]).toEqual([true, false, true]);
  });

  it("forgets the wait on a step that does not wrap", () => {
    const { wrap, plain } = held();
    expect([wrap(1000), plain(1200), wrap(1300), wrap(1600)]).toEqual([
      false,
      true,
      false,
      false,
    ]);
    expect(wrap(1700)).toBe(true);
  });

  it("wraps at once on a fresh press after a waiting hold, and forgets the wait", () => {
    const { wrap } = held();
    wrap(1000);
    expect(wrap(1100, false)).toBe(true);
    expect([wrap(1150), wrap(1549), wrap(1550)]).toEqual([false, false, true]);
  });
});
