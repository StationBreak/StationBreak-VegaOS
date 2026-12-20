import React from "react";
import { act, create } from "react-test-renderer";
import { GUIDE_COLORS } from "./guideTheme";
import { KeyHintRow } from "./KeyHintRow";
import {
  backHint,
  changeHint,
  hintRank,
  okHint,
  spokenHint,
  visibleHints,
} from "./keyHints";
import { flatStyle, hintLine } from "./testing";

// Fire's hint row (core/ui KeyHint.kt, KeyHintTest.kt at v1.0.0): a cap per key, OK round, one spoken line.
const pairs = [changeHint("Change"), okHint("Next"), backHint("Close")];

describe("spokenHint", () => {
  it("reads each pair in order, the arrows as words, three spaces apart; an empty row reads nothing", () => {
    expect(spokenHint(pairs)).toBe(
      "Left or right Change   OK Next   Back Close",
    );
    expect(spokenHint([])).toBe("");
  });

  it("a key says its own name when it has no spoken one", () => {
    expect(spokenHint([backHint("Close")])).toBe("Back Close");
  });
});

describe("KeyHintRow", () => {
  const mount = (p: typeof pairs) => {
    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(<KeyHintRow pairs={p} />);
    });
    return tree;
  };

  it("draws a cap and its action per pair, the caps outlined in the palette, OK round and the others square", () => {
    const tree = mount(pairs);
    const texts = tree.root.findAll((n) => (n.type as unknown) === "Text");
    expect(texts.map((t) => t.children.join(""))).toEqual([
      "◂ ▸",
      "Change",
      "OK",
      "Next",
      "Back",
      "Close",
    ]);
    const [arrows, , ok, , back] = texts.map((t) => flatStyle(t.props.style));
    const c = GUIDE_COLORS.dark;
    for (const cap of [arrows, ok, back]) {
      expect(cap.borderColor).toBe(c.keyCapStroke);
      expect(cap.color).toBe(c.textPrimary);
    }
    expect(ok.borderRadius).toBeGreaterThan(arrows.borderRadius as number);
    expect(arrows.borderRadius).toBe(back.borderRadius);
    expect(flatStyle(texts[1].props.style).color).toBe(c.textSecondary);
  });

  it("is one spoken line, not a cap at a time", () => {
    const tree = mount(pairs);
    expect(hintLine(tree)).toBe("Left or right Change   OK Next   Back Close");
    const row = tree.root.find(
      (n) => typeof n.type === "string" && n.props.testID === "key-hint-row",
    );
    expect(row.props.accessible).toBe(true);
  });

  it("draws nothing for an empty row (Fire's busy sign-out drops it)", () => {
    expect(mount([]).toJSON()).toBeNull();
  });
});

// Fire's HintFlow (HintFlowTest.kt at v1.0.0): a row too narrow for all its pairs drops whole pairs, the highest rank first.
describe("visibleHints", () => {
  const ranks = [1, 2, 0, 3]; // OK, Left, Back, Menu in display order
  const widths = [100, 100, 100, 100];

  it("keeps every pair when the row is wide enough", () => {
    expect(visibleHints(widths, ranks, 10, 430)).toEqual([
      true,
      true,
      true,
      true,
    ]);
  });

  it("drops Menu first, then Left, then OK, and never Back", () => {
    expect(visibleHints(widths, ranks, 10, 429)).toEqual([
      true,
      true,
      true,
      false,
    ]);
    expect(visibleHints(widths, ranks, 10, 320)).toEqual([
      true,
      true,
      true,
      false,
    ]);
    expect(visibleHints(widths, ranks, 10, 319)).toEqual([
      true,
      false,
      true,
      false,
    ]);
    expect(visibleHints(widths, ranks, 10, 210)).toEqual([
      true,
      false,
      true,
      false,
    ]);
    expect(visibleHints(widths, ranks, 10, 209)).toEqual([
      false,
      false,
      true,
      false,
    ]);
    expect(visibleHints(widths, ranks, 10, 0)).toEqual([
      false,
      false,
      true,
      false,
    ]);
  });

  it("a pair that does not fit keeps every later pair out too, even a narrow one", () => {
    expect(visibleHints([50, 300, 50, 20], [1, 2, 0, 3], 10, 200)).toEqual([
      true,
      false,
      true,
      false,
    ]);
  });

  it("ranks the pairs by key: Back, OK, Left and Right, Menu", () => {
    expect(
      [
        backHint("x"),
        okHint("x"),
        changeHint("x"),
        { key: "Menu", action: "x" },
      ].map(hintRank),
    ).toEqual([0, 1, 2, 3]);
  });
});

describe("KeyHintRow that fits", () => {
  const four = [
    okHint("Watch"),
    backHint("Exit live TV"),
    { key: "Menu", action: "Open the menu" },
  ];
  const layout = (width: number) => ({
    nativeEvent: { layout: { width, height: 40, x: 0, y: 0 } },
  });

  // The pairs drawn in the row (not the read-out, which is always the whole row's), as "key action".
  const drawn = (tree: ReturnType<typeof create>) =>
    tree.root
      .findAll(
        (n) => typeof n.type === "string" && n.props.testID === "key-hint",
      )
      .map((n) =>
        n
          .findAll((t) => (t.type as unknown) === "Text")
          .map((t) => t.children.join(""))
          .join(" "),
      );

  it("shows every pair until it is measured, then drops the lowest-ranked pair that no longer fits", () => {
    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(<KeyHintRow fit pairs={four} />);
    });
    expect(drawn(tree)).toHaveLength(3);
    const row = tree.root.find(
      (n) => typeof n.type === "string" && n.props.testID === "key-hint-row",
    );
    const natural = tree.root.findAll(
      (n) =>
        typeof n.type === "string" &&
        typeof n.props.onLayout === "function" &&
        n.props.testID !== "key-hint-row",
    );
    expect(natural).toHaveLength(3);
    act(() => {
      for (const n of natural) n.props.onLayout(layout(200));
      row.props.onLayout(layout(500));
    });
    // 3 x 200 plus two gaps does not fit 500: Menu goes, OK and Back stay.
    expect(drawn(tree)).toEqual(["OK Watch", "Back Exit live TV"]);
    act(() => row.props.onLayout(layout(2000)));
    expect(drawn(tree)).toHaveLength(3);
    // The read-out is the whole row's however many are drawn.
    expect(row.props["aria-label"]).toContain("Menu Open the menu");
  });

  it("a row that does not ask to fit never drops a pair", () => {
    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(<KeyHintRow pairs={four} />);
    });
    expect(drawn(tree)).toHaveLength(3);
  });
});
