import React from "react";
import * as ReactNative from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { DAY_START, MIN, dayOf } from "../live/liveFixtures";
import { Guide } from "./Guide";
import { dayTimeText } from "./guideDetails";

// What the hint line says OK does on a later programme, and that OK does it (the Fire's "OK Watch channel", GuideScreen.kt:405-420).

type KeyEvent = { eventType: string; eventKeyAction: number };
let mockKeys: ((e: KeyEvent) => void) | null = null;
jest.mock(
  "@amazon-devices/react-native-kepler",
  () => ({
    useTVEventHandler: (h: (e: KeyEvent) => void) => {
      mockKeys = h;
    },
  }),
  { virtual: true },
);
jest.mock("../debugTrace", () => ({
  trace: jest.fn(),
  errorClass: () => "error",
}));

const base = dayOf(1, [
  [0, 60, "a", 0],
  [60, 120, "b", 0],
]);
const DAYS = [
  { ...base, channel: { ...base.channel, source: { kind: "custom" } } },
] as unknown as React.ComponentProps<typeof Guide>["days"];

const key = (eventType: string) =>
  act(() => mockKeys?.({ eventType, eventKeyAction: 0 }));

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
const lines = (tree: ReactTestRenderer): string[] =>
  tree.root
    .findAll((n) => (n.type as unknown) === "Text")
    .map((n) => n.children.join(""));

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
    { ...day, channel: { ...day.channel, source: { kind: "custom" } } },
  ] as unknown as React.ComponentProps<typeof Guide>["days"];
})();

describe("OK on a later programme", () => {
  it("says Watch channel, and tunes that channel by its number", () => {
    const { tree, onTune } = mount();
    key("right");
    expect(lines(tree).join("|")).toContain("OK  Watch channel");
    expect(lines(tree).join("|")).not.toContain("OK  Info");
    key("select");
    expect(onTune).toHaveBeenCalledTimes(1);
    expect(onTune).toHaveBeenCalledWith(1);
    // That the live screen then closes the guide for a guide tune is its own test: LiveScreen.test.tsx, "the guide (#175)".
  });

  it("on the programme on air says Watch", () => {
    const { tree } = mount();
    expect(lines(tree).join("|")).toContain("OK  Watch  ·");
  });

  it("on a slate that is on air says Watch and tunes it", () => {
    const { tree, onTune } = mount({}, SLATE_DAYS);
    expect(lines(tree).join("|")).toContain("OK  Watch  ·");
    key("select");
    expect(onTune).toHaveBeenCalledWith(1);
  });
});

describe("with the switch off (selectLikeFire: false), the earlier behaviour and a hint that says what OK does", () => {
  it("a later programme says Info, and OK opens it without tuning", () => {
    const { tree, onTune } = mount({ selectLikeFire: false });
    key("right");
    expect(lines(tree).join("|")).toContain("OK  Info");
    key("select");
    expect(onTune).not.toHaveBeenCalled();
    expect(lines(tree).join("|")).toContain("Back  Close");
    expect(lines(tree).join("|")).not.toContain("OK  Info");
  });

  it("the programme on air says Watch and tunes", () => {
    const { tree, onTune } = mount({ selectLikeFire: false });
    expect(lines(tree).join("|")).toContain("OK  Watch  ·");
    key("select");
    expect(onTune).toHaveBeenCalledWith(1);
  });

  it("a slate on air says nothing about OK (it does nothing), where the hint used to say Watch", () => {
    const { tree, onTune } = mount({ selectLikeFire: false }, SLATE_DAYS);
    expect(lines(tree).join("|")).not.toContain("OK  Watch");
    key("select");
    expect(onTune).not.toHaveBeenCalled();
  });
});

describe("the hint says what Back will do (Fire's backHintOf)", () => {
  it("on the playing cell Back opens the menu, away from it Back goes to what is playing", () => {
    const { tree } = mount({ currentChannel: 1 });
    expect(lines(tree).join("|")).toContain("Back  Open the menu");
    key("right");
    expect(lines(tree).join("|")).toContain("Back  To what's playing");
  });

  it("in the menu row the line is only Back: Close the menu after Menu", () => {
    const { tree } = mount({ currentChannel: 1 });
    key("menu");
    const shown = lines(tree).join("|");
    expect(shown).toContain("Back  Close the menu");
    expect(shown).not.toContain("OK  Watch");
    // (Exit live TV, the label of a row Back opened, is checked on the nav state in guideNav.test.ts: Back reaches the guide through the
    // platform's back handler, not this key event.)
  });

  it("the switch off (backLabel: false) says Close, as before", () => {
    const { tree } = mount({ currentChannel: 1, backLabel: false });
    expect(lines(tree).join("|")).toContain("Back  Close");
    expect(lines(tree).join("|")).not.toContain("Open the menu");
  });
});

describe("the clock in the header (Fire's guide clock, MON 8:12 PM)", () => {
  it("shows the weekday and the time of now at the left of the header", () => {
    const { tree } = mount();
    expect(lines(tree)).toContain(dayTimeText(DAY_START + 10 * MIN));
  });

  it("the switch off (showClock: false) shows none, as before", () => {
    const { tree } = mount({ showClock: false });
    expect(lines(tree)).not.toContain(dayTimeText(DAY_START + 10 * MIN));
  });
});
