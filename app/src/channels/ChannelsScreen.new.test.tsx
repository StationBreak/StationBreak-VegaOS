// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The New channel row of the Channels screen: drawn where a channel can be saved, and OK on it asks for one.

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { FlashList } from "@shopify/flash-list";
import { ChannelsScreen } from "./ChannelsScreen";
import { NEW_FOCUS } from "./channelsModel";
import { withTheme } from "../layout/testing";
import { runEngine } from "../runEngine";

const mockKeys: ((event: unknown) => void)[] = [];
jest.mock("@amazon-devices/react-native-kepler", () => ({
  useTVEventHandler: (handler: (event: unknown) => void) => {
    mockKeys.push(handler);
  },
}));
jest.mock("@shopify/flash-list", () => {
  const { Fragment, createElement } = jest.requireActual("react");
  return {
    FlashList: (props: {
      data: readonly unknown[];
      renderItem: (info: { item: unknown; index: number }) => unknown;
    }) =>
      createElement(
        Fragment,
        null,
        props.data.map((item, index) =>
          createElement(
            Fragment,
            { key: index },
            props.renderItem({ item, index }) as never,
          ),
        ),
      ),
  };
});

const RUN = runEngine({
  librarySize: 400,
  nowMs: BigInt(Date.UTC(2026, 10, 12, 20, 0, 0)),
  offsetMinutes: 0,
  clock: () => 0,
});

it("draws New channel and hands OK on it to onNew, without closing", async () => {
  const onNew = jest.fn();
  const onClose = jest.fn();
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(
      withTheme(
        <ChannelsScreen
          ctx={{
            lineup: RUN.lineup,
            hidden: new Map(),
            nowMs: BigInt(Date.UTC(2026, 10, 12, 20, 0, 0)),
            boundaryMs: RUN.boundaryMs,
            canCopy: true,
          }}
          choices={[]}
          focus={NEW_FOCUS}
          onSave={jest.fn()}
          onReset={jest.fn()}
          onHousehold={jest.fn()}
          onWatch={jest.fn()}
          onNew={onNew}
          onClose={onClose}
        />,
        null,
      ),
    );
  });
  expect(JSON.stringify(tree.toJSON())).toContain("New channel");
  // Fire's line under the list.
  expect(JSON.stringify(tree.toJSON())).toContain(
    "The more channels you switch on, the longer the guide takes to get ready.",
  );
  // The keys move the focus, and the focus moves the list: the platform must not scroll it too.
  expect(tree.root.findByType(FlashList).props.scrollEnabled).toBe(false);
  act(() => mockKeys[mockKeys.length - 1]({ eventType: "select" }));
  expect(onNew).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
  act(() => tree.unmount());
});

it("opens a row's actions while a reset plans, and changes or watches nothing from them (Fire submit while choosing)", async () => {
  const calls = {
    onSave: jest.fn(),
    onWatch: jest.fn(),
    onClose: jest.fn(),
  };
  const id = RUN.lineup.channels[0].id.value;
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(
      withTheme(
        <ChannelsScreen
          ctx={{
            lineup: RUN.lineup,
            hidden: new Map(),
            nowMs: BigInt(Date.UTC(2026, 10, 12, 20, 0, 0)),
            boundaryMs: RUN.boundaryMs,
          }}
          choices={[]}
          focus={id}
          choosing
          onReset={jest.fn()}
          onHousehold={jest.fn()}
          {...calls}
        />,
        null,
      ),
    );
  });
  const select = () =>
    act(() => mockKeys[mockKeys.length - 1]({ eventType: "select" }));
  const said = () => JSON.stringify(tree.toJSON());
  expect(said()).not.toContain("About this channel");
  select();
  expect(said()).toContain("About this channel");
  // Every action but About stays where it is.
  select();
  expect(said()).toContain("About this channel");
  expect(calls.onSave).not.toHaveBeenCalled();
  expect(calls.onWatch).not.toHaveBeenCalled();
  expect(calls.onClose).not.toHaveBeenCalled();
  act(() => tree.unmount());
});
