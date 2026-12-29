import React from "react";
import { Text } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { DAY_START, MIN, dayOf } from "../live/liveFixtures";
import { Guide } from "./Guide";
import { slotOf } from "./guideDetails";
import type { GuideRow } from "./guideModel";
import { RunLabel } from "./RunLabel";
import { useRowRuns } from "./useRowRuns";

// The grid's one label over a run of short programmes (Fire `RunLabelView`), at 1920 wide.

let mockKeys: (e: { eventType: string; eventKeyAction: number }) => void;
jest.mock("@amazon-devices/react-native-kepler", () => ({
  useTVEventHandler: (h: typeof mockKeys) => {
    mockKeys = h;
  },
}));
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
  __esModule: true,
  default: () => ({ width: 1920, height: 1080, scale: 1, fontScale: 1 }),
}));

const TITLE = "A Short With a Long Name";

function mount(cells = 6, currentChannel?: number, channels = 1) {
  const days = Array.from({ length: channels }, (_row, c) => {
    const base = dayOf(
      c + 1,
      Array.from(
        { length: cells },
        (_, i) => [i * 10, i * 10 + 10, "short"] as const,
      ),
    );
    return {
      ...base,
      channel: {
        ...base.channel,
        source: { kind: "custom", rules: { maxRating: null } },
      },
    };
  }) as unknown as React.ComponentProps<typeof Guide>["days"];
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
        currentChannel={currentChannel}
      />,
    );
  });
  return tree;
}

const pending = (tree: ReactTestRenderer) =>
  tree.root.findAll(
    (n) => n.type === Text && n.props.testID === "guide-run-measure",
  );
// One layout pass: every text waiting to be measured is laid out, 14 px a character.
const measure = (tree: ReactTestRenderer) =>
  act(() => {
    for (const n of pending(tree)) {
      const width = String(n.props.children).length * 14;
      n.props.onLayout({ nativeEvent: { layout: { width } } });
    }
  });
const runCells = (tree: ReactTestRenderer) =>
  tree.root
    .findAll((n) => String(n.type) === "View" && n.props.accessible === true)
    .map((n) => String(n.props.accessibilityLabel))
    .filter((label) => label.startsWith(`${TITLE}, `));

// The words in the grid: the panel above it names the focused programme too.
const gridTexts = (tree: ReactTestRenderer) =>
  tree.root
    .find((n) => String(n.type) === "View" && n.props.testID === "guide-grid")
    .findAllByType(Text)
    .map((n) => [n.props.children].flat().join(""));

it("writes a run of cut titles once, with its count, after one layout pass", () => {
  const tree = mount();
  expect(gridTexts(tree).filter((t) => t === TITLE)).toHaveLength(6);
  measure(tree);
  expect(pending(tree)).toHaveLength(0);
  // The focused cell (the first) writes its own title; the label writes it once for the rest.
  expect(gridTexts(tree).filter((t) => t === TITLE)).toHaveLength(2);
  expect(gridTexts(tree)).toContain(" \u00B7 6");
  // The cells that write no title, or do, still say it.
  expect(runCells(tree)).toHaveLength(6);
  act(() => mockKeys({ eventType: "right", eventKeyAction: 0 }));
  expect(gridTexts(tree).filter((t) => t === TITLE)).toHaveLength(2);
  act(() => tree.unmount());
});

it("gives each cell of a run the full spoken label, titled or not", () => {
  const tree = mount(6, 1);
  measure(tree);
  const at = (min: number) => DAY_START + min * MIN;
  const slot = (i: number) => slotOf(at(i * 10), at(i * 10 + 10));
  expect(runCells(tree)).toEqual([
    `${TITLE}, ${slot(0)}, on now, playing`,
    ...[1, 2, 3, 4, 5].map((i) => `${TITLE}, ${slot(i)}`),
  ]);
  act(() => tree.unmount());
});

it("does not say playing on a row that is not the current channel", () => {
  const tree = mount(6, 1, 2);
  measure(tree);
  const slot = slotOf(DAY_START, DAY_START + 10 * MIN);
  expect(runCells(tree).filter((l) => l.includes("on now"))).toEqual([
    `${TITLE}, ${slot}, on now, playing`,
    `${TITLE}, ${slot}, on now`,
  ]);
  act(() => tree.unmount());
});

it("marks only the focused cell selected, as Fire", () => {
  const tree = mount(6, 1);
  const selected = () =>
    tree.root
      .findAll((n) => String(n.type) === "View" && n.props.accessible === true)
      .filter((n) =>
        String(n.props.accessibilityLabel).startsWith(`${TITLE}, `),
      )
      .map((n) => n.props["aria-selected"]);
  expect(selected()).toEqual([true, false, false, false, false, false]);
  act(() => mockKeys({ eventType: "right", eventKeyAction: 0 }));
  expect(selected()).toEqual([false, true, false, false, false, false]);
  // Fire selects no cell under the menu, or with focus on the channel column.
  const none = [false, false, false, false, false, false];
  act(() => mockKeys({ eventType: "menu", eventKeyAction: 0 }));
  expect(selected()).toEqual(none);
  // A held Menu repeats without a release, and does not close what it opened.
  act(() => mockKeys({ eventType: "menu", eventKeyAction: 0 }));
  expect(selected()).toEqual(none);
  act(() => mockKeys({ eventType: "menu", eventKeyAction: 1 }));
  act(() => mockKeys({ eventType: "menu", eventKeyAction: 0 }));
  expect(selected()).toEqual([false, true, false, false, false, false]);
  act(() => mockKeys({ eventType: "left", eventKeyAction: 0 }));
  act(() => mockKeys({ eventType: "left", eventKeyAction: 0 }));
  expect(selected()).toEqual(none);
  act(() => tree.unmount());
});

it("counts the whole run, not only the cells in view", () => {
  const tree = mount(20);
  measure(tree);
  // The 120 minutes in view hold 12 of the 20; the next is drawn past the columns, to the screen's edge.
  expect(runCells(tree)).toHaveLength(13);
  expect(gridTexts(tree)).toContain(" \u00B7 20");
  act(() => tree.unmount());
});

it("draws no label in less room than it needs", () => {
  const cells = [0, 1].map((i) => ({
    startMs: DAY_START + i * 10 * MIN,
    endMs: DAY_START + (i + 1) * 10 * MIN,
  })) as unknown as GuideRow["cells"];
  const view = {
    originMs: DAY_START,
    viewportStartMs: DAY_START,
    spanMs: 120 * MIN,
    gridWidth: 1560,
    s: (px: number) => px,
  };
  const run = { first: 0, last: 1, title: TITLE, startMs: cells[0].startMs };
  // Two 130 px cells, less the 2 px gap and 24 px each side.
  const drawn = (need: number) => {
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(
        <RunLabel
          run={{ ...run, endMs: cells[1].endMs }}
          need={need}
          cells={cells}
          focusedIndex={null}
          view={view}
          height={80}
        />,
      );
    });
    return tree.toJSON() !== null;
  };
  expect(drawn(210)).toBe(true);
  expect(drawn(211)).toBe(false);
});

it.each([
  // The count whole and the least of a title, 46 px.
  ["a long title", TITLE, 4 * 14 + 46],
  // All of a shorter one.
  ["a short title", "Hi", 4 * 14 + 2 * 14],
])("needs room for the count and %s", (_name, title, need) => {
  // Five minute cells are compact, so cut whatever their title.
  const row = {
    cells: [0, 1].map((i) => ({
      startMs: DAY_START + i * 5 * MIN,
      endMs: DAY_START + (i + 1) * 5 * MIN,
      kind: "programme",
      title,
      info: null,
    })),
  } as unknown as GuideRow;
  const view = {
    originMs: DAY_START,
    spanMs: 120 * MIN,
    gridWidth: 1560,
    s: (px: number) => px,
  };
  let result!: ReturnType<typeof useRowRuns>;
  function Probe() {
    result = useRowRuns([row], view, true, 1);
    return result.measurer;
  }
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(<Probe />);
  });
  measure(tree);
  expect(result.rows[0].map((r) => r.need)).toEqual([need]);
  act(() => tree.unmount());
});
