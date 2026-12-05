import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { LineupResult } from "../data/lineupSource";
import { ChannelsRoute } from "./ChannelsRoute";
import type { ChoicesKeeper } from "./choicesWriter";
import { FIT_CASES, flatStyle, marginsAt, withFit } from "../layout/testing";
import { runEngine } from "../runEngine";

// The Channels screen (the manage view) keeps its title and its list to the safe area of the viewer's screen fit (S3b). Synthetic data.

jest.mock(
  "@amazon-devices/react-native-kepler",
  () => ({ useTVEventHandler: () => undefined }),
  { virtual: true },
);

// The list is the library's; its props are all the test reads.
jest.mock("@shopify/flash-list", () => ({ FlashList: () => null }));

const RUN = runEngine({
  librarySize: 400,
  nowMs: BigInt(Date.UTC(2026, 10, 12, 20, 0, 0)),
  offsetMinutes: 0,
  clock: () => 0,
});
const KEEPER: ChoicesKeeper = {
  read: () => Promise.resolve([]),
  write: () => Promise.resolve(true),
  forget: () => Promise.resolve(true),
};

describe("the Channels screen's margins follow the screen fit", () => {
  it("the title and the list keep to the sides, the title to the top and the list to the bottom", async () => {
    for (const [stored, share] of FIT_CASES) {
      let tree!: ReactTestRenderer;
      await act(async () => {
        tree = create(
          withFit(
            <ChannelsRoute
              run={RUN as unknown as LineupResult}
              store={KEEPER}
              mustStore={false}
              onDone={jest.fn()}
            />,
            stored,
          ),
        );
      });
      const [side, edge] = marginsAt(share);
      const list = tree.root.find(
        (n) => n.props.contentContainerStyle !== undefined,
      );
      const content = flatStyle(list.props.contentContainerStyle);
      expect([content.paddingLeft, content.paddingRight]).toEqual([side, side]);
      expect(content.paddingBottom as number).toBeGreaterThanOrEqual(edge);
      const title = tree.root.find(
        (n) =>
          (n.type as unknown) === "View" &&
          flatStyle(n.props.style).paddingTop === edge,
      );
      expect([
        flatStyle(title.props.style).paddingLeft,
        flatStyle(title.props.style).paddingRight,
      ]).toEqual([side, side]);
      act(() => tree.unmount());
    }
  });
});
