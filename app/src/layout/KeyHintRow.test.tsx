import React from "react";
import { act, create } from "react-test-renderer";
import { GUIDE_COLORS } from "./guideTheme";
import { KeyHintRow } from "./KeyHintRow";
import { backHint, changeHint, okHint, spokenHint } from "./keyHints";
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
    const row = tree.root.find((n) => n.props.testID === "key-hint-row");
    expect(row.props.accessible).toBe(true);
  });

  it("draws nothing for an empty row (Fire's busy sign-out drops it)", () => {
    expect(mount([]).toJSON()).toBeNull();
  });
});
