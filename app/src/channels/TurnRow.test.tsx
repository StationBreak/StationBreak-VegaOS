// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// A value row's Left and Right.

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { SetupButton } from "../setup/SetupFrame";
import { TurnRow } from "./TurnRow";

type Key = { eventType: string; eventKeyAction: number };
let mockKey: (event: Key) => void = () => undefined;
jest.mock("@amazon-devices/react-native-kepler", () => ({
  TVFocusGuideView: "TVFocusGuideView",
  useTVEventHandler: (handler: (event: Key) => void) => {
    mockKey = handler;
  },
}));
jest.mock("../setup/SetupFrame", () => ({ SetupButton: () => null }));

it("turns with Left and Right only while focused, and not on a release", () => {
  const onTurn = jest.fn();
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <TurnRow label="Number: 200" onPress={jest.fn()} onTurn={onTurn} />,
    );
  });
  const press = (eventType: string, eventKeyAction = 0) =>
    act(() => mockKey({ eventType, eventKeyAction }));
  const focus = (now: boolean) =>
    act(() => tree.root.findByType(SetupButton).props.onFocused(now));

  press("right");
  expect(onTurn).not.toHaveBeenCalled();
  focus(true);
  press("right");
  press("right", 1);
  press("left");
  press("up");
  expect(onTurn.mock.calls).toEqual([[1], [-1]]);
  focus(false);
  press("left");
  expect(onTurn).toHaveBeenCalledTimes(2);
  act(() => tree.unmount());
});
