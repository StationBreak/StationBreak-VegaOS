import React from "react";
import { Text as NativeText } from "react-native";
import TestRenderer, { act } from "react-test-renderer";
import { Text } from "./Text";

const mockUseFonts = jest.fn();
jest.mock("@amazon-devices/expo-font", () => ({
  useFonts: (map: unknown) => mockUseFonts(map),
}));

import { FontsGate } from "./FontsGate";
import { SET_FONT_FILES } from "./setType";
import { FONT_FILES } from "./typography";

function render(): TestRenderer.ReactTestRenderer {
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(
      <FontsGate>
        <Text>hello</Text>
      </FontsGate>,
    );
  });
  return r;
}

describe("FontsGate", () => {
  it("loads every bundled font and draws nothing until they are ready", () => {
    mockUseFonts.mockReturnValue([false, null]);
    const r = render();
    expect(mockUseFonts).toHaveBeenCalledWith({
      ...FONT_FILES,
      ...SET_FONT_FILES,
    });
    expect(r.toJSON()).toBeNull();
  });

  it("draws the children once loaded", () => {
    mockUseFonts.mockReturnValue([true, null]);
    expect(render().root.findAllByType(NativeText)).toHaveLength(1);
  });

  it("draws the children when loading failed", () => {
    mockUseFonts.mockReturnValue([false, new Error("x")]);
    expect(render().root.findAllByType(NativeText)).toHaveLength(1);
  });
});

describe("Text", () => {
  it("is Manrope Regular unless the style says otherwise", () => {
    let r!: TestRenderer.ReactTestRenderer;
    act(() => {
      r = TestRenderer.create(
        <>
          <Text>a</Text>
          <Text style={{ fontFamily: "Manrope-Bold" }}>b</Text>
        </>,
      );
    });
    const [a, b] = r.root.findAllByType(NativeText);
    expect(a.props.style).toEqual([
      { fontFamily: "Manrope-Regular" },
      undefined,
    ]);
    expect(b.props.style).toEqual([
      { fontFamily: "Manrope-Regular" },
      { fontFamily: "Manrope-Bold" },
    ]);
  });
});
