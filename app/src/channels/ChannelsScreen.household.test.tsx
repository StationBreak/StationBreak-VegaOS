import React from "react";
import { AccessibilityInfo } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { LineupResult } from "../data/lineupSource";
import { ChannelsRoute } from "./ChannelsRoute";
import { ChannelsScreen } from "./ChannelsScreen";
import { NEWER_APP_LINE } from "./channelsModel";
import type { ChoicesKeeper } from "./choicesWriter";
import { flatStyle, withTheme } from "../layout/testing";
import { runEngine } from "../runEngine";

// The "Use my collections" row (#547): the stick showed the label and the state run together ("Use my collectionsOn") and the hint
// run off the right edge. The label now takes the room the state leaves and the hint wraps. Synthetic data.

jest.mock("@amazon-devices/react-native-kepler", () => ({
  useTVEventHandler: (handler: (event: unknown) => void) => {
    mockRemote = handler;
  },
}));
let mockRemote: (event: unknown) => void = () => undefined;
// The list is the library's: here it draws every item through the screen's own `renderItem`.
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
}) as unknown as LineupResult;
const KEEPER: ChoicesKeeper = {
  read: () => Promise.resolve([]),
  write: () => Promise.resolve(true),
  forget: () => Promise.resolve(true),
};

describe("the Use my collections row", () => {
  it("keeps the label and the state apart and lets the hint wrap", async () => {
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(
        withTheme(
          <ChannelsRoute
            run={RUN}
            store={KEEPER}
            mustStore={false}
            onDone={jest.fn()}
          />,
          null,
        ),
      );
    });
    const texts = tree.root.findAll((n) => (n.type as unknown) === "Text");
    const textOf = (n: { props: { children?: unknown } }) =>
      [n.props.children].flat(Infinity).join("");
    const label = texts.find((t) => textOf(t) === "Use my collections");
    expect(label).toBeDefined();
    expect(flatStyle(label?.props.style).flex).toBe(1);
    const state = texts.find((t) => textOf(t) === "On");
    expect(state).toBeDefined();
    const hint = texts.find((t) =>
      textOf(t).startsWith("Built-in channels can use collections"),
    );
    expect(hint).toBeDefined();
    expect(textOf(hint!)).toMatch(/Changes start at .* tomorrow\.$/);
    expect(hint?.props.numberOfLines).toBeUndefined();
    // The card stacks the label row over the hint (a column), so the hint has the card's width to wrap in, not what a row leaves.
    let card = hint!.parent;
    while (card && flatStyle(card.props.style).flexDirection == null) {
      card = card.parent;
    }
    expect(flatStyle(card?.props.style).flexDirection).toBe("column");
  });
});

describe("the header's note lines", () => {
  it("say Fire's words in Fire's order: why nothing changes, the save warning, then a reset being planned", async () => {
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(
        withTheme(
          <ChannelsScreen
            ctx={{
              lineup: RUN.lineup,
              hidden: new Map(),
              nowMs: RUN.nowMs,
              boundaryMs: RUN.boundaryMs,
            }}
            choices={[]}
            onSave={jest.fn()}
            onReset={jest.fn()}
            onHousehold={jest.fn()}
            onWatch={jest.fn()}
            onClose={jest.fn()}
            notice="A synthetic warning"
            readOnly="A synthetic reason"
            choosing
          />,
          null,
        ),
      );
    });
    const notes = tree.root
      .findAll(
        (n) =>
          (n.type as unknown) === "Text" &&
          n.props.accessibilityLiveRegion === "polite",
      )
      .map((n) => n.props.children);
    expect(notes).toEqual([
      "A synthetic reason",
      "A synthetic warning",
      "Choosing channels…",
    ]);
    act(() => tree.unmount());
  });
});

describe("what a screen reader is told", () => {
  it("is the line the focus is on, as the screen opens and as it moves", async () => {
    const said = jest
      .spyOn(AccessibilityInfo, "announceForAccessibility")
      .mockImplementation(() => undefined);
    await act(async () => {
      create(
        withTheme(
          <ChannelsRoute
            run={RUN}
            store={KEEPER}
            mustStore={false}
            onDone={jest.fn()}
          />,
          null,
        ),
      );
    });
    expect(said).toHaveBeenLastCalledWith(expect.stringMatching(/^\d+, /));
    const opened = said.mock.lastCall?.[0];
    await act(async () => {
      mockRemote({ eventType: "down", eventKeyAction: 0 });
    });
    expect(said.mock.lastCall?.[0]).not.toBe(opened);
    expect(said).toHaveBeenLastCalledWith(expect.stringMatching(/^\d+, /));
    said.mockRestore();
  });
});

describe("a builder being made ready", () => {
  it("is said under the title, and a focus move is told", async () => {
    const onMoved = jest.fn();
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(
        withTheme(
          <ChannelsScreen
            ctx={{
              lineup: RUN.lineup,
              hidden: new Map(),
              nowMs: RUN.nowMs,
              boundaryMs: RUN.boundaryMs,
            }}
            choices={[]}
            gettingReady
            onMoved={onMoved}
            onSave={jest.fn()}
            onReset={jest.fn()}
            onHousehold={jest.fn()}
            onWatch={jest.fn()}
            onClose={jest.fn()}
          />,
          null,
        ),
      );
    });
    const lines = tree.root
      .findAll((n) => (n.type as unknown) === "Text")
      .map((n) => [n.props.children].flat(Infinity).join(""));
    expect(lines).toContain("Getting your channels ready");
    await act(async () => {
      mockRemote({ eventType: "down", eventKeyAction: 0 });
    });
    expect(onMoved).toHaveBeenCalledTimes(1);
    // The sheet opening counts too, the focus staying on its row: to the first row, its actions, About (last).
    const press = async (...events: string[]) => {
      for (const eventType of events) {
        await act(async () => {
          mockRemote({ eventType, eventKeyAction: 0 });
        });
      }
    };
    await press("down", "down", "select");
    await press(...Array<string>(9).fill("down"));
    onMoved.mockClear();
    await press("select");
    expect(onMoved).toHaveBeenCalledTimes(1);
  });
});

describe("the actions of a channel from a newer app (Fire `UnusableCustom`)", () => {
  it.each([
    ['{"kind":"custom"}', true],
    ["{}", false],
  ])("says why it cannot be edited for %s: %s", async (rawJson, newer) => {
    const first = RUN.lineup.channels[0];
    const lineup = {
      ...RUN.lineup,
      channels: RUN.lineup.channels.map((c) =>
        c === first
          ? { ...c, source: { kind: "unusable" as const, rawJson } }
          : c,
      ),
    };
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(
        withTheme(
          <ChannelsScreen
            ctx={{
              lineup,
              hidden: new Map(),
              nowMs: RUN.nowMs,
              boundaryMs: RUN.boundaryMs,
            }}
            choices={[]}
            focus={first.id.value}
            onSave={jest.fn()}
            onReset={jest.fn()}
            onHousehold={jest.fn()}
            onWatch={jest.fn()}
            onClose={jest.fn()}
          />,
          null,
        ),
      );
    });
    await act(async () => {
      mockRemote({ eventType: "select", eventKeyAction: 0 });
    });
    const lines = tree.root
      .findAll((n) => (n.type as unknown) === "Text")
      .map((n) => [n.props.children].flat(Infinity).join(""));
    expect(lines).toContain("About this channel");
    expect(lines.includes(NEWER_APP_LINE)).toBe(newer);
    act(() => tree.unmount());
  });
});
