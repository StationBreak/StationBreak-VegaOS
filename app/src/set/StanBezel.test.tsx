import React from "react";
import { act, create } from "react-test-renderer";
import { Path } from "@amazon-devices/react-native-svg";
import { StanBezel, stanBezelFor, type StanBezelSize } from "./StanBezel";

const drawn = (size: StanBezelSize) => {
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(<StanBezel size={size} />);
  });
  return tree.root.findAllByType(Path).map((p) => p.props.d as string);
};

describe("Stan's bezel (Fire StanBezelTest)", () => {
  it("is thin from 180 dp tall and bold under it", () => {
    expect([180, 300, 179.9, 30].map(stanBezelFor)).toEqual([
      "thin",
      "thin",
      "bold",
      "bold",
    ]);
  });

  it("draws each size's outer edge from its SVG", () => {
    // The outer edge is the fill, after the two clip paths: S4a ends 51 right of the middle, S4b 55.
    expect(drawn("thin")[2]).toContain("0 0 1 51-40");
    expect(drawn("bold")[2]).toContain("0 0 1 55-40");
  });
});
