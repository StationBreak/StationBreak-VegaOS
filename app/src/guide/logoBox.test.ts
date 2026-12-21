// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { logoBox } from "./logoBox";

// Fire `LogoTitle`: scaled down to fit the block, never up; the block is 70% of the panel wide, the plate's padding inside it.

describe("logoBox", () => {
  test("a logo that fits is drawn at its own size", () => {
    expect(logoBox({ width: 200, height: 50 }, 1000, 100, 0)).toEqual({
      width: 200,
      height: 50,
    });
  });

  test("a tall logo is scaled to the block's height, in proportion", () => {
    expect(logoBox({ width: 400, height: 200 }, 1000, 100, 0)).toEqual({
      width: 200,
      height: 100,
    });
  });

  test("a wide logo is scaled to 70% of the panel", () => {
    expect(logoBox({ width: 2000, height: 100 }, 1000, 100, 0)).toEqual({
      width: 700,
      height: 35,
    });
  });

  test("the plate's padding comes out of both sides of the room", () => {
    // Room: 700 - 20 wide, 100 - 20 tall.
    expect(logoBox({ width: 2000, height: 100 }, 1000, 100, 10)).toEqual({
      width: 680,
      height: 34,
    });
    expect(logoBox({ width: 160, height: 160 }, 1000, 100, 10)).toEqual({
      width: 80,
      height: 80,
    });
  });

  test("no size or no room is no box", () => {
    expect(logoBox({ width: 0, height: 10 }, 1000, 100, 0)).toBeNull();
    expect(logoBox({ width: 10, height: 0 }, 1000, 100, 0)).toBeNull();
    expect(logoBox({ width: 10, height: 10 }, 0, 100, 0)).toBeNull();
    expect(logoBox({ width: 10, height: 10 }, 1000, 20, 10)).toBeNull();
  });
});
