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
// These cases are about what a change does, so Pro is on; the free viewer's note has its own cases.
const mockPro = { on: true };
jest.mock("../kids/proGate", () =>
  Object.defineProperty(
    { ...jest.requireActual<object>("../kids/proGate") },
    "PRO_ENTITLED",
    { get: () => mockPro.on, enumerable: true },
  ),
);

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

// The screen with a reset planning or not, on `focus`; `plan` turns that without losing where the viewer is.
async function planning(focus: string) {
  const calls = {
    onSave: jest.fn(),
    onReset: jest.fn(),
    onHousehold: jest.fn(),
    onWatch: jest.fn(),
    onClose: jest.fn(),
  };
  const at = (choosing: boolean) =>
    withTheme(
      <ChannelsScreen
        ctx={{
          lineup: RUN.lineup,
          hidden: new Map(),
          nowMs: BigInt(Date.UTC(2026, 10, 12, 20, 0, 0)),
          boundaryMs: RUN.boundaryMs,
        }}
        choices={[]}
        focus={focus}
        choosing={choosing}
        {...calls}
      />,
      null,
    );
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(at(true));
  });
  // Down and up: a press with no release is taken for one held key.
  const press = (eventType: string) => {
    act(() => mockKeys[mockKeys.length - 1]({ eventType }));
    act(() => mockKeys[mockKeys.length - 1]({ eventType, eventKeyAction: 1 }));
  };
  const plan = (choosing: boolean) => act(() => tree.update(at(choosing)));
  const taken = () =>
    [calls.onSave, calls.onWatch, calls.onReset].reduce(
      (n, f) => n + f.mock.calls.length,
      0,
    );
  return { tree, press, plan, taken };
}

it("opens a row's actions while a reset plans, and takes none of them until it is done (Fire submit while choosing)", async () => {
  const t = await planning(RUN.lineup.channels[0].id.value);
  const said = () => JSON.stringify(t.tree.toJSON());
  expect(said()).not.toContain("About this channel");
  t.press("select");
  expect(said()).toContain("About this channel");
  // The first action watches or switches: not taken while planning, and the panel stays.
  t.press("select");
  expect(said()).toContain("About this channel");
  expect(t.taken()).toBe(0);
  t.plan(false);
  t.press("select");
  expect(t.taken()).toBeGreaterThan(0);
  act(() => t.tree.unmount());
});

it("asks to reset again while a reset plans, as Fire, and starts no second one", async () => {
  const t = await planning("reset");
  t.press("select");
  // The question opens on Cancel; up to the answer that resets.
  t.press("up");
  t.press("select");
  expect(t.taken()).toBe(0);
  t.plan(false);
  t.press("select");
  expect(t.taken()).toBe(1);
  act(() => t.tree.unmount());
});

it("drops Getting ready once the replan lands under the open screen", async () => {
  const first = RUN.lineup.channels.find((c) => c.state === "on")!;
  const planned = {
    ...RUN.lineup,
    channels: RUN.lineup.channels.map((c) =>
      c === first ? { ...c, state: "userHidden" as const } : c,
    ),
  };
  const ctx = {
    lineup: RUN.lineup,
    hidden: new Map(),
    nowMs: BigInt(Date.UTC(2026, 10, 12, 20, 0, 0)),
    boundaryMs: RUN.boundaryMs,
  };
  const screen = (context: typeof ctx & { planned: typeof RUN.lineup }) =>
    withTheme(
      <ChannelsScreen
        ctx={context}
        choices={[]}
        onSave={jest.fn()}
        onReset={jest.fn()}
        onHousehold={jest.fn()}
        onWatch={jest.fn()}
        onClose={jest.fn()}
      />,
      null,
    );
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(screen({ ...ctx, planned }));
  });
  expect(JSON.stringify(tree.toJSON())).toContain("Getting ready");
  await act(async () => {
    tree.update(screen({ ...ctx, planned: RUN.lineup }));
  });
  expect(JSON.stringify(tree.toJSON())).not.toContain("Getting ready");
});
