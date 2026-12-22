import React from "react";
import { Text } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { DAY_START, MIN, dayOf } from "../live/liveFixtures";
import { Guide } from "./Guide";

// The grid's one label over a run of short programmes (Fire `RunLabelView`), at 1920 wide.

let mockKeys: (e: { eventType: string; eventKeyAction: number }) => void;
jest.mock(
  "@amazon-devices/react-native-kepler",
  () => ({
    useTVEventHandler: (h: typeof mockKeys) => {
      mockKeys = h;
    },
  }),
  { virtual: true },
);
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
  __esModule: true,
  default: () => ({ width: 1920, height: 1080, scale: 1, fontScale: 1 }),
}));

const TITLE = "A Short With a Long Name";

function mount() {
  const base = dayOf(
    1,
    [0, 1, 2, 3, 4, 5].map((i) => [i * 10, i * 10 + 10, "short"] as const),
  );
  const days = [
    { ...base, channel: { ...base.channel, source: { kind: "custom" } } },
  ] as unknown as React.ComponentProps<typeof Guide>["days"];
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <Guide
        days={days}
        nowMs={DAY_START}
        describe={() => ({
          title: TITLE,
          seriesName: null,
          kind: "Movie",
          seasonNumber: null,
          episodeNumber: null,
          productionYear: null,
          runtimeMs: 10 * MIN,
        })}
        onTune={jest.fn()}
        onClose={jest.fn()}
      />,
    );
  });
  return tree;
}

const measure = (tree: ReactTestRenderer) => {
  for (let pass = 0; pass < 3; pass++) {
    const pending = tree.root.findAll(
      (n) => n.type === Text && n.props.testID === "guide-run-measure",
    );
    act(() => {
      for (const n of pending) {
        const width = String(n.props.children).length * 14;
        n.props.onLayout({ nativeEvent: { layout: { width } } });
      }
    });
  }
};

// The words in the grid: the panel above it names the focused programme too.
const gridTexts = (tree: ReactTestRenderer) =>
  tree.root
    .find((n) => String(n.type) === "View" && n.props.testID === "guide-grid")
    .findAllByType(Text)
    .map((n) => [n.props.children].flat().join(""));

it("writes a run of cut titles once, with its count", () => {
  const tree = mount();
  expect(gridTexts(tree).filter((t) => t === TITLE)).toHaveLength(6);
  measure(tree);
  // The focused cell (the first) writes its own title; the label writes it once for the rest.
  expect(gridTexts(tree).filter((t) => t === TITLE)).toHaveLength(2);
  expect(gridTexts(tree)).toContain(" \u00B7 6");
  act(() => mockKeys({ eventType: "right", eventKeyAction: 0 }));
  expect(gridTexts(tree).filter((t) => t === TITLE)).toHaveLength(2);
  act(() => tree.unmount());
});
