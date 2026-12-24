// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The copy step's place on the page.

import React from "react";
import { StyleSheet, View } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { CopyChannelScreen } from "./CopyChannelScreen";

jest.mock("../stan/openingGate", () => ({
  addBackListener: () => ({ remove: () => undefined }),
}));
jest.mock("../setup/SetupFrame", () => ({
  SetupButton: () => null,
  SetupField: () => null,
}));

it("keeps both screen margins, so half the page ends left of the picture", () => {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <CopyChannelScreen
        name="Mine"
        number={600}
        summary="Shuffle"
        problem={null}
        onSave={jest.fn()}
        onBack={jest.fn()}
      />,
    );
  });
  const page = StyleSheet.flatten(tree.root.findAllByType(View)[0].props.style);
  expect(page.paddingRight).toBe(page.paddingLeft);
  expect(page.paddingRight).toBeGreaterThan(0);
  act(() => tree.unmount());
});
