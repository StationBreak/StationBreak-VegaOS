import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { TransportStrip } from "./TransportStrip";

function render(line: string, seeking: boolean) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <TransportStrip line={line} seeking={seeking} />,
    );
  });
  return tree;
}

const spinners = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findAll(
    (n) => typeof n.type === "string" && n.props.testID === "progress-spinner",
  );

describe("TransportStrip", () => {
  it("is nothing with no words and no seek under way", () => {
    expect(render("", false).toJSON()).toBeNull();
  });

  it("says the words, with no spinner", () => {
    const tree = render("Paused", false);
    expect(JSON.stringify(tree.toJSON())).toContain("Paused");
    expect(spinners(tree)).toHaveLength(0);
    act(() => tree.unmount());
  });

  it("turns a spinner read as Seeking while a seek is under way, with or without words", () => {
    for (const line of ["", "20 seconds behind"]) {
      const tree = render(line, true);
      expect(spinners(tree)[0].props["aria-label"]).toBe("Seeking");
      act(() => tree.unmount());
    }
  });
});
