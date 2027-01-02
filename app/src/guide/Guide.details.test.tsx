import React from "react";
import * as ReactNative from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { MetaRow } from "./MetaRow";
import { SET_LOOK } from "./setLook";
import { DAY_START, MIN, dayOf } from "../live/liveFixtures";
import { Guide } from "./Guide";
import { TagRow } from "./TagRow";
import { DETAILS_DWELL_MS } from "./useItemDetails";

// The details panel's meta line and overview from the server, once the focus has rested (Fire `restOn`, GuidePanel.kt). Synthetic details.

jest.mock("@amazon-devices/react-native-kepler", () => ({
  useTVEventHandler: () => undefined,
}));
jest.mock("../debugTrace", () => ({
  trace: jest.fn(),
  errorClass: () => "error",
}));

const base = dayOf(1, [
  [0, 60, "a", 0],
  [60, 120, "b", 0],
]);
const DAYS = [
  {
    ...base,
    channel: {
      ...base.channel,
      source: { kind: "custom", rules: { maxRating: null } },
    },
  },
] as unknown as React.ComponentProps<typeof Guide>["days"];

function mount(
  over: Partial<React.ComponentProps<typeof Guide>> = {},
  days: React.ComponentProps<typeof Guide>["days"] = DAYS,
): { tree: ReactTestRenderer; onTune: jest.Mock } {
  const onTune = jest.fn();
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <Guide
        days={days}
        nowMs={DAY_START + 10 * MIN}
        describe={(id) => ({
          title: `Show ${id}`,
          seriesName: null,
          kind: "Movie",
          seasonNumber: null,
          episodeNumber: null,
          productionYear: null,
          runtimeMs: null,
        })}
        onTune={onTune}
        onClose={jest.fn()}
        dayEndMs={DAY_START + 1440 * MIN}
        {...over}
      />,
    );
  });
  return { tree, onTune };
}
// The Text lines, and each hint row as it is read out ("OK Watch   Back Close", Fire's spokenHint).
const lines = (tree: ReactTestRenderer): string[] => [
  ...tree.root
    .findAll((n) => (n.type as unknown) === "Text")
    .map((n) => n.children.join("")),
  ...tree.root
    .findAll((n) => n.props.testID === "key-hint-row")
    .map((n) => String(n.props["aria-label"])),
];

beforeEach(() => {
  jest.spyOn(ReactNative, "useWindowDimensions").mockReturnValue({
    width: 1920,
    height: 1080,
    scale: 1,
    fontScale: 1,
  });
});
afterEach(() => jest.restoreAllMocks());

// A channel that is in a slate now (no item), then a programme.
const SLATE_DAYS = (() => {
  const day = dayOf(1, [
    [0, 60, null],
    [60, 120, "b", 0],
  ]);
  return [
    {
      ...day,
      channel: {
        ...day.channel,
        source: { kind: "custom", rules: { maxRating: null } },
      },
    },
  ] as unknown as React.ComponentProps<typeof Guide>["days"];
})();

const DETAILS = {
  overview: "A synthetic story about nothing.",
  productionYear: 2004,
  genres: ["Drama", "Mystery", "Crime"],
  runtime: 50n * 60_000n,
  officialRating: "TV-14",
  criticRating: 68,
  communityRating: 7.84,
  media: {
    videoWidth: 1920,
    videoHeight: 1080,
    audioChannels: 2,
    hasSubtitles: true,
  },
  logo: null,
};

describe("the details panel's server details", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("shows the lineup's own line first, then the genres and the overview once the focus has rested", async () => {
    const load = jest.fn(() => Promise.resolve(DETAILS));
    const { tree } = mount({ loadDetails: load });
    expect(lines(tree).join("|")).not.toContain("A synthetic story");
    expect(load).not.toHaveBeenCalled();
    await act(async () => {
      jest.advanceTimersByTime(DETAILS_DWELL_MS);
      await Promise.resolve();
    });
    expect(load).toHaveBeenCalledTimes(1);
    const shown = lines(tree).join("|");
    expect(shown).toContain("2004 · 50 min · Drama, Mystery");
    expect(shown).toContain("A synthetic story about nothing.");
    // The tags, in Fire's order: rating, picture, sound, CC, the two scores.
    const tags = tree.root
      .findAll(
        (n) => typeof n.type === "string" && n.props.testID === "panel-tag",
      )
      .map((n) => n.props["aria-label"]);
    expect(tags).toEqual([
      "TV-14",
      "HD",
      "Stereo",
      "CC",
      "Critics 68%",
      "Audience 7.8",
    ]);
    expect(tree.root.findByType(TagRow).props.stroke).toBe(
      SET_LOOK.dark.keyCapStroke,
    );
    // The NOW word is Fire's accent, the set's coral.
    expect(tree.root.findByType(MetaRow).props.accent).toBe(
      SET_LOOK.dark.nowLine,
    );
  });

  it("asks nothing for a slate, and a guide with no way to ask shows what the lineup holds", async () => {
    const load = jest.fn(() => Promise.resolve(DETAILS));
    mount({ loadDetails: load }, SLATE_DAYS);
    const { tree } = mount();
    await act(async () => {
      jest.advanceTimersByTime(DETAILS_DWELL_MS * 2);
      await Promise.resolve();
    });
    expect(load).not.toHaveBeenCalled();
    expect(lines(tree).join("|")).not.toContain("A synthetic story");
  });

  it("leaves out the panel's last lines whole when it is short, the overview first (Fire's drop order)", async () => {
    const { tree } = mount({ loadDetails: () => Promise.resolve(DETAILS) });
    await act(async () => {
      jest.advanceTimersByTime(DETAILS_DWELL_MS);
      await Promise.resolve();
    });
    const slot = (key: string) =>
      tree.root.find(
        (n) =>
          typeof n.type === "string" && n.props.testID === `panel-slot-${key}`,
      );
    const dropped = () =>
      ["title", "channel", "time", "progress", "meta", "tags"].filter(
        (k) => slot(k).props.accessibilityElementsHidden === true,
      );
    const size = (height: number) => ({
      nativeEvent: { layout: { height, width: 400, x: 0, y: 0 } },
    });
    const measure = (gridY: number) =>
      act(() => {
        // Every line is 100 tall; the hint row is 50; the grid starts at `gridY`.
        ["title", "channel", "time", "progress", "meta", "tags"].forEach((k) =>
          slot(k).props.onLayout(size(100)),
        );
        const host = (id: string) =>
          tree.root.find(
            (n) => typeof n.type === "string" && n.props.testID === id,
          );
        host("panel-hint").props.onLayout(size(50));
        host("guide-grid").props.onLayout({
          nativeEvent: { layout: { y: gridY, height: 1, width: 1, x: 0 } },
        });
      });
    expect(dropped()).toEqual([]);
    measure(4000);
    expect(dropped()).toEqual([]);
    expect(lines(tree).join("|")).toContain("A synthetic story about nothing.");
    measure(300);
    // Room for one 100-tall line: the channel, which is kept longest; the rest are out whole.
    expect(dropped()).toEqual(["title", "time", "progress", "meta", "tags"]);
    measure(4000);
    expect(dropped()).toEqual([]);
  });

  it("draws the lines in Fire's order: channel, title, episode, meta, tags, then the progress line and the time", async () => {
    const { tree } = mount({ loadDetails: () => Promise.resolve(DETAILS) });
    await act(async () => {
      jest.advanceTimersByTime(DETAILS_DWELL_MS);
      await Promise.resolve();
    });
    const order = tree.root
      .findAll(
        (n) =>
          typeof n.type === "string" &&
          String(n.props.testID).startsWith("panel-slot-"),
      )
      .map((n) => String(n.props.testID).slice("panel-slot-".length));
    // The programme is on now (the clock is ten minutes into it), so its progress line comes before the time.
    expect(order).toEqual([
      "channel",
      "title",
      "meta",
      "tags",
      "progress",
      "time",
    ]);
  });
});
