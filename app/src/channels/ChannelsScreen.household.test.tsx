import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { LineupResult } from "../data/lineupSource";
import { ChannelsRoute } from "./ChannelsRoute";
import type { ChoicesKeeper } from "./choicesWriter";
import { flatStyle, withTheme } from "../layout/testing";
import { runEngine } from "../runEngine";

// The "Use my collections" row (#547): the stick showed the label and the state run together ("Use my collectionsOn") and the hint
// run off the right edge. The label now takes the room the state leaves and the hint wraps. Synthetic data.

jest.mock(
  "@amazon-devices/react-native-kepler",
  () => ({ useTVEventHandler: () => undefined }),
  { virtual: true },
);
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
    expect(flatStyle(state?.props.style).marginLeft).toBeGreaterThan(0);
    const hint = texts.find((t) =>
      textOf(t).startsWith("Built-in channels can use collections"),
    );
    expect(hint).toBeDefined();
    expect(textOf(hint!)).toMatch(/Changes start at .* tomorrow\.$/);
    expect(hint?.props.numberOfLines).toBeUndefined();
  });
});
