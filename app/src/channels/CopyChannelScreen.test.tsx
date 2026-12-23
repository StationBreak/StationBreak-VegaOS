// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The sheet of a channel of the viewer's own: Delete channel asks first.

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { SetupButton } from "../setup/SetupFrame";
import { CopyChannelScreen } from "./CopyChannelScreen";

let mockBack: (() => boolean) | null = null;
jest.mock("../stan/openingGate", () => ({
  addBackListener: (listener: () => boolean) => {
    mockBack = listener;
    return { remove: () => undefined };
  },
}));
jest.mock("../setup/SetupFrame", () => ({
  SetupButton: () => null,
  SetupField: () => null,
}));

describe("Delete channel", () => {
  let tree: ReactTestRenderer | null = null;
  afterEach(() => act(() => tree?.unmount()));
  const labels = () =>
    tree!.root.findAllByType(SetupButton).map((b) => b.props.label);
  const press = (label: string) =>
    act(() =>
      tree!.root
        .findAllByType(SetupButton)
        .find((b) => b.props.label === label)!
        .props.onPress(),
    );

  it("asks first; Cancel and Back keep the channel, Delete removes it", () => {
    const onDelete = jest.fn();
    const onBack = jest.fn();
    act(() => {
      tree = create(
        <CopyChannelScreen
          name="Mine"
          number={600}
          problem={null}
          onSave={jest.fn()}
          onBack={onBack}
          onDelete={onDelete}
        />,
      );
    });
    expect(labels()).toEqual(["Save", "Delete channel"]);
    press("Delete channel");
    expect(labels()).toEqual(["Cancel", "Delete"]);
    press("Cancel");
    press("Delete channel");
    act(() => void mockBack!());
    expect(labels()).toEqual(["Save", "Delete channel"]);
    expect(onBack).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
    press("Delete channel");
    press("Delete");
    expect(onDelete).toHaveBeenCalledTimes(1);
  });
});
