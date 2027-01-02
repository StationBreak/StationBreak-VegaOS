import React from "react";
import * as ReactNative from "react-native";
import { StyleSheet, Text } from "react-native";
import { GUIDE_COLORS, SHEET_SCRIM } from "../layout/guideTheme";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { DAY_START, MIN, dayOf } from "../live/liveFixtures";
import { Guide } from "./Guide";
import { paletteFor } from "./guidePalette";
import { dayTimeText, formatRange } from "./guideDetails";
import { SpokenFocus } from "../layout/SpokenFocus";

// What the hint line says OK does on a later programme, and that OK does it (the Fire's "OK Watch channel", GuideScreen.kt:405-420).

type KeyEvent = { eventType: string; eventKeyAction: number };
let mockKeys: ((e: KeyEvent) => void) | null = null;
jest.mock("@amazon-devices/react-native-kepler", () => ({
  useTVEventHandler: (h: (e: KeyEvent) => void) => {
    mockKeys = h;
  },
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

describe("OK on a later programme", () => {
  it("says Watch channel, and tunes that channel by its number", () => {
    const { tree, onTune } = mount();
    key("right");
    expect(lines(tree).join("|")).toContain("OK Watch channel");
    expect(lines(tree).join("|")).not.toContain("OK Info");
    key("select");
    expect(onTune).toHaveBeenCalledTimes(1);
    expect(onTune).toHaveBeenCalledWith(1);
    // That the live screen then closes the guide for a guide tune is its own test: LiveScreen.test.tsx, "the guide (#175)".
  });

  it("on the programme on air says Watch", () => {
    const { tree } = mount();
    expect(lines(tree).join("|")).toContain(
      "OK Watch   \u25C2 About this channel   Back",
    );
  });

  it("on a slate that is on air says Watch and tunes it", () => {
    const { tree, onTune } = mount({}, SLATE_DAYS);
    expect(lines(tree).join("|")).toContain(
      "OK Watch   \u25C2 About this channel   Back",
    );
    key("select");
    expect(onTune).toHaveBeenCalledWith(1);
  });
});

describe("with the switch off (selectLikeFire: false), the earlier behaviour and a hint that says what OK does", () => {
  it("a later programme says Info, and OK opens it without tuning", () => {
    const { tree, onTune } = mount({ selectLikeFire: false });
    key("right");
    expect(lines(tree).join("|")).toContain("OK Info");
    key("select");
    expect(onTune).not.toHaveBeenCalled();
    expect(lines(tree).join("|")).toContain("Back Close");
    expect(lines(tree).join("|")).not.toContain("OK Info");
  });

  it("the programme on air says Watch and tunes", () => {
    const { tree, onTune } = mount({ selectLikeFire: false });
    expect(lines(tree).join("|")).toContain(
      "OK Watch   \u25C2 About this channel   Back",
    );
    key("select");
    expect(onTune).toHaveBeenCalledWith(1);
  });

  it("a slate on air says nothing about OK (it does nothing), where the hint used to say Watch", () => {
    const { tree, onTune } = mount({ selectLikeFire: false }, SLATE_DAYS);
    expect(lines(tree).join("|")).not.toContain("OK Watch");
    key("select");
    expect(onTune).not.toHaveBeenCalled();
  });
});

describe("the hint says what Back will do (Fire's backHintOf)", () => {
  it("on the playing cell Back opens the menu, away from it Back goes to what is playing", () => {
    const { tree } = mount({ currentChannel: 1 });
    expect(lines(tree).join("|")).toContain("Back Open the menu");
    key("right");
    expect(lines(tree).join("|")).toContain("Back To what's playing");
  });

  it("in the menu row the line is only Back: Close the menu after Menu", () => {
    const { tree } = mount({ currentChannel: 1 });
    key("menu");
    const shown = lines(tree).join("|");
    expect(shown).toContain("Back Close the menu");
    expect(shown).not.toContain("OK Watch");
    // (Exit live TV, the label of a row Back opened, is checked on the nav state in guideNav.test.ts: Back reaches the guide through the
    // platform's back handler, not this key event.)
  });

  // The revert is exactly the old hint, also in the menu row: the cell's own line with "Back Close".
  it("the switch off keeps the old hint in the menu row too (OK and Back Close)", () => {
    const { tree } = mount({ currentChannel: 1, backLabel: false });
    key("menu");
    expect(lines(tree).join("|")).toContain("OK Watch   Back Close");
  });

  // "Exit live TV": Back from the playing cell opens the menu row (its last step), and Back there leaves live TV. Back reaches the guide through
  // the platform's back handler.
  it("Back on the playing cell opens the menu row saying Exit live TV, and Back there leaves (onClose fires)", () => {
    let backPress: () => boolean = () => false;
    jest
      .spyOn(ReactNative.BackHandler, "addEventListener")
      .mockImplementation((_event, handler) => {
        backPress = handler as () => boolean;
        return { remove: jest.fn() } as unknown as ReturnType<
          typeof ReactNative.BackHandler.addEventListener
        >;
      });
    const onClose = jest.fn();
    const { tree } = mount({ currentChannel: 1, onClose });
    act(() => {
      backPress();
    });
    expect(lines(tree).join("|")).toContain("Back Exit live TV");
    expect(onClose).not.toHaveBeenCalled();
    act(() => {
      backPress();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("the switch off (backLabel: false) says Close, as before", () => {
    const { tree } = mount({ currentChannel: 1, backLabel: false });
    expect(lines(tree).join("|")).toContain("Back Close");
    expect(lines(tree).join("|")).not.toContain("Open the menu");
  });
});

describe("the panel's channel line says Playing for the channel live TV is on (Fire's GuidePanel)", () => {
  it("when it is the playing channel", () => {
    const { tree } = mount({ currentChannel: 1 });
    expect(lines(tree).join("|")).toContain("1 · Channel 1 · Playing");
  });

  it("not for another channel, or when none is playing", () => {
    const other = mount({ currentChannel: 2 });
    expect(lines(other.tree).join("|")).not.toContain("Playing");
    const none = mount({ currentChannel: null });
    expect(lines(none.tree).join("|")).not.toContain("Playing");
  });

  // The Fire clamps the channel line to one line with an ellipsis (GuidePanel.kt `maxLines = 1, overflow = Ellipsis`): a long name must not
  // make the panel grow and push the hint line down.
  it("the channel line is one line even with a long channel name", () => {
    const long = dayOf(1, [[0, 60, "a", 0]], null, "N".repeat(200));
    const days = [
      {
        ...long,
        channel: {
          ...long.channel,
          source: { kind: "custom", rules: { maxRating: null } },
        },
      },
    ] as unknown as React.ComponentProps<typeof Guide>["days"];
    const { tree } = mount({ currentChannel: 1 }, days);
    const line = tree.root
      .findAllByType(Text)
      .find((t) => [t.props.children].flat().join("").includes("Playing"));
    expect(line?.props.numberOfLines).toBe(1);
  });

  it("the switch off (playingMarker: false) says nothing, as before", () => {
    const { tree } = mount({ currentChannel: 1, playingMarker: false });
    expect(lines(tree).join("|")).not.toContain("Playing");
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

describe("the panel's time line for a programme that is over has no trailing status (Fire's LaterTimes shows none)", () => {
  // Programme a ended at minute 125 and is still on the grid (the window starts at minute 120); b is on now. Left from b reaches a.
  // The programmes sit on LOCAL times (8:00 PM on 6 July 2026 and after), so the slot can be asserted as a literal in any time zone.
  const LOCAL_8PM = new Date(2026, 6, 6, 20, 0).getTime();
  const O = Math.round((LOCAL_8PM - DAY_START) / MIN);
  const day = dayOf(1, [
    [O, O + 25, "a", 0],
    [O + 25, O + 100, "b", 0],
  ]);
  const OVER = [
    {
      ...day,
      channel: {
        ...day.channel,
        source: { kind: "custom", rules: { maxRating: null } },
      },
    },
  ] as unknown as React.ComponentProps<typeof Guide>["days"];
  const NOW = DAY_START + (O + 28) * MIN;
  const A = [DAY_START + O * MIN, DAY_START + (O + 25) * MIN] as const;

  it("shows the slot alone", () => {
    const { tree } = mount({ nowMs: NOW, currentChannel: 1 }, OVER);
    key("left");
    expect(lines(tree)).toContain("8:00 – 8:25 PM");
    expect(lines(tree).join("|")).not.toContain("Ended");
  });

  it("with the switches off it is the slot as before and Ended", () => {
    const { tree } = mount(
      {
        nowMs: NOW,
        currentChannel: 1,
        panelWording: { noEndedStatus: false, slotLikeFire: false },
      },
      OVER,
    );
    key("left");
    expect(lines(tree)).toContain(formatRange(A[0], A[1]));
    expect(lines(tree)).toContain("Ended");
  });
});

describe("the grid cell and the channel box say the same words as the panel (the Fire's grid and channel box do)", () => {
  const day = dayOf(1, [
    [0, 60, null],
    [60, 120, "gone"],
  ]);
  const days = [
    {
      ...day,
      channel: {
        ...day.channel,
        source: { kind: "custom", rules: { maxRating: null } },
      },
    },
  ] as unknown as React.ComponentProps<typeof Guide>["days"];
  const describeNone = () => null;

  it("a slate on the grid is the OFF THE AIR plate, a programme that left is Removed", () => {
    const { tree } = mount({ describe: describeNone }, days);
    const shown = lines(tree);
    expect(shown).toContain("OFF THE AIR");
    expect(shown.join("|")).toContain("Removed");
    expect(shown.join("|")).not.toContain("Unavailable");
  });

  it("with the switches off the cells are as before (Off air until, Unavailable)", () => {
    const { tree } = mount(
      {
        describe: describeNone,
        panelWording: { offTheAirWord: false, removedWord: false },
      },
      days,
    );
    const shown = lines(tree).join("|");
    expect(shown).toContain("Off air until");
    expect(shown).toContain("Unavailable");
    expect(shown).not.toContain("OFF THE AIR");
  });
});

describe("the label on the picture (Fire: PictureLabelBar)", () => {
  const labelOf = (tree: ReactTestRenderer) =>
    tree.root.findAll(
      (n) =>
        (n.type as unknown) === "View" &&
        n.props.pointerEvents === "none" &&
        typeof n.props.accessibilityLabel === "string" &&
        /^\d+ /.test(n.props.accessibilityLabel),
    );

  it("names the playing channel and its programme, and is absent with no channel named", () => {
    const withChannel = mount({ currentChannel: 1 });
    expect(labelOf(withChannel.tree)).toHaveLength(1);
    expect(labelOf(withChannel.tree)[0].props.accessibilityLabel).toBe(
      "1 Now playing: Show a",
    );
    const without = mount({ currentChannel: undefined });
    expect(labelOf(without.tree)).toHaveLength(0);
  });
});

describe("the menu sheet (Fire: GuideMenu.kt, a left sheet over the dimmed guide)", () => {
  const flat = (tree: ReactTestRenderer) =>
    tree.root
      .findAll((n) => (n.type as unknown) === "View")
      .map((n) => StyleSheet.flatten(n.props.style) ?? {});

  it("is not drawn until the menu opens, then dims the guide at 55% and sits on the theme's sheet colour", () => {
    const { tree } = mount();
    expect(flat(tree).some((st) => st.backgroundColor === SHEET_SCRIM)).toBe(
      false,
    );
    key("menu");
    const c = GUIDE_COLORS.dark;
    expect(flat(tree).some((st) => st.backgroundColor === SHEET_SCRIM)).toBe(
      true,
    );
    expect(
      flat(tree).some(
        (st) => st.backgroundColor === c.sheet && st.position === "absolute",
      ),
    ).toBe(true);
  });

  it("rings the focused entry with no fill, as Fire's panelFocus, and Down moves it one entry, Up back", () => {
    const { tree } = mount();
    key("menu");
    const c = GUIDE_COLORS.dark;
    const texts = () =>
      tree.root
        .findAll((n) => (n.type as unknown) === "Text")
        .map((n) => ({
          text: n.children.join(""),
          style: StyleSheet.flatten(n.props.style) ?? {},
        }));
    const entry = (name: string) => texts().find((t) => t.text === name);
    key("down");
    expect(entry("Channels")?.style).toMatchObject({
      borderColor: paletteFor(c).ring,
      color: paletteFor(c).text,
    });
    expect(entry("Channels")?.style.backgroundColor).toBeUndefined();
    expect(entry("Settings")?.style).toMatchObject({
      borderColor: "transparent",
      color: paletteFor(c).text,
    });
    key("down");
    expect(entry("Settings")?.style).toMatchObject({
      borderColor: paletteFor(c).ring,
    });
    key("up");
    expect(entry("Channels")?.style).toMatchObject({
      borderColor: paletteFor(c).ring,
    });
  });
});

describe("the menu row's items", () => {
  it("say Channels, Settings and Exit (the Fire's menu; Sign out is in the Settings sheet), and with the switch off Channels, Sign out and Exit", () => {
    const on = mount();
    key("menu");
    const row = lines(on.tree).join("|");
    expect(row).toContain("Channels");
    expect(row).toContain("Settings");
    expect(row).not.toContain("Sign out");
    const off = mount({ settingsMenu: false });
    key("menu");
    const rowOff = lines(off.tree).join("|");
    expect(rowOff).toContain("Sign out");
    expect(rowOff).not.toContain("Settings");
  });
});

describe("the About entry and its sheet (Fire: About <channel>, first in the menu)", () => {
  it("is the first entry, named for the focused channel, and Select asks for its properties", () => {
    const onMenu = jest.fn();
    const onAbout = jest.fn();
    const { tree } = mount({ onMenu, onAbout });
    key("menu");
    const row = lines(tree).join("|");
    expect(row).toMatch(/About \S/);
    expect(row.indexOf("About")).toBeLessThan(row.indexOf("Channels"));
    key("select");
    expect(onAbout).toHaveBeenCalledWith(expect.any(String));
    expect(onMenu).not.toHaveBeenCalled();
  });
});

describe("what a screen reader is told of the panel (Fire's DetailsPanel live region)", () => {
  const voice = (tree: ReactTestRenderer): string =>
    tree.root.findByType(SpokenFocus).props.words;
  const live = (tree: ReactTestRenderer) =>
    tree.root.find(
      (n) =>
        (n.type as unknown) === "View" &&
        n.props["aria-live"] === "polite" &&
        n.props["aria-label"] === undefined,
    );

  it("says a programme without the minutes left, and keeps its lines out of the live region", () => {
    const { tree } = mount({
      describe: () => ({
        title: "Show a",
        seriesName: null,
        kind: "Movie",
        seasonNumber: null,
        episodeNumber: null,
        productionYear: 1999,
        runtimeMs: null,
      }),
    });
    expect(voice(tree)).toContain("1 · Channel 1, Show a, Now, 1999, ");
    expect(voice(tree)).not.toContain("min");
    expect(
      live(tree).findAll((n) => (n.type as unknown) === "Text"),
    ).toHaveLength(0);
  });

  it("on the channel column, the box is read out by the live region", () => {
    const { tree } = mount();
    key("left");
    expect(voice(tree)).toBe("");
    expect(
      live(tree).findAll((n) => (n.type as unknown) === "Text"),
    ).not.toHaveLength(0);
  });
});
