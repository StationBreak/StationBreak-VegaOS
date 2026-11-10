// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { logName } from "../logName";

/** A class at the top of its file: its constructor name has no `$`. */
class TopLevel {}

describe("logName", () => {
  class Outer {
    static readonly Watching = class Watching {};

    static readonly Tuning = class Tuning {
      static readonly Deeper = class Deeper {};
    };
  }

  test("a nested class is named without its outer classes", () => {
    expect(logName(new Outer.Watching())).toBe("Watching");
    expect(logName(new Outer.Tuning())).toBe("Tuning");
    expect(logName(new Outer.Tuning.Deeper())).toBe("Deeper");
  });

  test("a top-level class is named by its own name", () => {
    expect(logName(new TopLevel())).toBe("TopLevel");
    expect(logName("x")).toBe("String");
  });

  test("an anonymous class has no name", () => {
    const anonymous = new (class {})();
    expect(logName(anonymous)).toBe("");
  });
});
