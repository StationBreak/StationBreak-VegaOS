import React from "react";
import { BackHandler, Dimensions, StyleSheet } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { SettingsSheet } from "./SettingsSheet";
import { LOCKED_NOTE, type FamilyView } from "./settingsSheet";
import { UPDATING_LINE } from "../libraries/updateLine";
import { scaleFor } from "../layout/designScale";
import { leftPanelStyle } from "../layout/fitLayout";
import { GUIDE_COLORS } from "../layout/guideTheme";
import { safeInsets } from "../layout/screenFit";
import {
  FIT_CASES,
  flatStyle,
  marginsAt,
  withFit,
  withPreferences,
  hintLine,
} from "../layout/testing";

jest.mock("../debugTrace", () => ({ traceFields: jest.fn() }));
import { traceFields } from "../debugTrace";

let back: () => boolean = () => false;
const remove = jest.fn();
beforeEach(() => {
  remove.mockClear();
  jest.spyOn(BackHandler, "addEventListener").mockImplementation((_e, h) => {
    back = h as () => boolean;
    return { remove } as unknown as ReturnType<
      typeof BackHandler.addEventListener
    >;
  });
});
afterEach(() => jest.restoreAllMocks());

const keys: { current: ((eventType: string) => void) | null } = {
  current: null,
};
beforeEach(() => {
  keys.current = null;
});
const press = (eventType: string) =>
  act(() => {
    keys.current?.(eventType);
  });
const text = (tree: ReactTestRenderer) =>
  tree.root
    .findAll((n) => (n.type as unknown) === "Text")
    .map((n) => n.children.join(""))
    .join("|");

function mount(over: Partial<React.ComponentProps<typeof SettingsSheet>> = {}) {
  const onClose = jest.fn();
  const onRow = jest.fn();
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <SettingsSheet
        onClose={onClose}
        onRow={onRow}
        keys={keys}
        libraries
        {...over}
      />,
    );
  });
  return { tree, onClose, onRow };
}

describe("SettingsSheet", () => {
  it("opens the user guide's QR code from the last row; only OK and Back leave it, back onto the row (Fire GuideUserGuide)", () => {
    const { tree, onRow, onClose } = mount({ libraries: false });
    const shown = () =>
      tree.root.findAll(
        (n) =>
          (n.type as unknown) === "View" && n.props.testID === "user-guide",
      ).length === 1;
    for (let i = 0; i < 4; i++) press("down");
    for (const leave of ["select", "back"]) {
      press("select");
      expect(shown()).toBe(true);
      expect(text(tree)).toContain(
        "User guide|Scan this with your phone\u2019s camera.|stationbreak.tv/guide",
      );
      // Kept, and nothing moves under it.
      press("up");
      press("left");
      expect(shown()).toBe(true);
      if (leave === "back") {
        act(() => {
          back();
        });
      } else press("select");
      expect(shown()).toBe(false);
    }
    expect(onClose).not.toHaveBeenCalled();
    expect(onRow).not.toHaveBeenCalled();
  });

  it("says how Update library stands under its row, and nothing before a press", () => {
    expect(text(mount({ updateLine: null }).tree)).not.toContain(UPDATING_LINE);
    const { tree } = mount({ updateLine: UPDATING_LINE });
    expect(text(tree)).toContain(`Update library|OK|${UPDATING_LINE}`);
    // Said with the row's description when the focus is on it: Appearance, Screen fit, the channel change, Libraries, then this row.
    for (let i = 0; i < 4; i++) press("down");
    const said = tree.root.findAll((n) =>
      String(n.props["aria-label"]).startsWith(
        `Update library, ${UPDATING_LINE}.`,
      ),
    );
    expect(said.length).toBeGreaterThan(0);
  });

  it("says Settings, the Library group with the Libraries link (a chevron), the Account group and the Sign out row, with the hint row", () => {
    const { tree } = mount();
    const t = text(tree);
    expect(t).toContain("Settings");
    expect(t).toContain("PICTURE");
    expect(t).toContain("Appearance");
    expect(t).toContain("Dark");
    expect(t).toContain("Screen fit");
    expect(t).toContain("Safe");
    expect(t).toContain("PLAYBACK");
    expect(t).toContain("When changing channel");
    expect(t).toContain("Stand-by card");
    expect(t).toContain("LIBRARY");
    expect(t).toContain("Libraries");
    expect(t).toContain("›");
    expect(t).toContain("ACCOUNT");
    expect(t).toContain("Update library");
    expect(t).toContain("Sign out");
    // The first row is a choice: Fire's hint row is "◂ ▸ Change", "OK Next", "Back Close".
    expect(hintLine(tree)).toBe("Left or right Change   OK Next   Back Close");
    expect(t).toContain("\u25C2 \u25B8");
  });

  it("draws the title, flags and locked note in Fire's type (two design pixels to its dp)", () => {
    const { tree } = mount({ family: { known: false } as FamilyView });
    const s = scaleFor(Dimensions.get("window").width);
    const styleOf = (words: string) =>
      StyleSheet.flatten(
        // The locked note shows under several rows: the first stands for all.
        tree.root.findAll(
          (n) =>
            (n.type as unknown) === "Text" && n.children.join("") === words,
        )[0].props.style,
      );
    expect(styleOf("Settings")).toMatchObject({
      fontSize: s(48),
      fontFamily: "Manrope-SemiBold",
    });
    expect(styleOf("PICTURE")).toMatchObject({
      fontSize: s(20),
      fontFamily: "SpaceMono-Bold",
    });
    expect(styleOf(LOCKED_NOTE)).toMatchObject({ fontSize: s(28) });
  });

  it("hint row follows the row under the D-pad: a link says Open, Update library Update, Sign out Sign out", () => {
    const { tree } = mount();
    press("down");
    press("down");
    press("down");
    expect(hintLine(tree)).toContain("OK Open");
    expect(hintLine(tree)).not.toContain("Change");
    press("down");
    expect(hintLine(tree)).toContain("OK Update");
    press("down");
    expect(hintLine(tree)).toContain("OK Sign out");
  });

  it("Left and Right step a choice back and on and stop at the ends (Fire), without asking the screen; they do nothing on a link", async () => {
    const kv = {
      getItem: jest.fn(async () => "light"),
      setItem: jest.fn(async () => undefined),
      removeItem: jest.fn(async () => undefined),
    };
    const onRow = jest.fn();
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(
        withPreferences(
          <SettingsSheet
            onClose={jest.fn()}
            onRow={onRow}
            keys={keys}
            libraries
          />,
          { theme: kv as never },
        ),
      );
    });
    // Appearance is Light: Right is the end of the row, nothing changes; Left goes back to Dark.
    press("right");
    await act(async () => undefined);
    expect(kv.setItem).not.toHaveBeenCalled();
    press("left");
    await act(async () => undefined);
    expect(kv.setItem).toHaveBeenLastCalledWith(expect.any(String), "dark");
    expect(text(tree)).toContain("Dark");
    press("left");
    await act(async () => undefined);
    expect(kv.setItem).toHaveBeenCalledTimes(1);
    press("down");
    press("right");
    press("down");
    press("left");
    press("down");
    press("right");
    expect(onRow).not.toHaveBeenCalled();
  });

  it("Select on the first three rows (Appearance, Screen fit, When changing channel) is the sheet's own and asks nothing of the screen; Down then Select asks for Libraries, then Update library, then Sign out; the sheet stays open every time", () => {
    const { onRow, onClose } = mount();
    press("select");
    press("down");
    press("select");
    press("down");
    press("select");
    expect(onRow).not.toHaveBeenCalled();
    press("down");
    press("select");
    expect(onRow).toHaveBeenLastCalledWith("libraries");
    press("down");
    press("select");
    expect(onRow).toHaveBeenLastCalledWith("update");
    press("down");
    press("select");
    expect(onRow).toHaveBeenLastCalledWith("signOut");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("without a Libraries row (no server) it has the Picture and Account groups, with no link", () => {
    const { tree, onRow } = mount({ libraries: false });
    const t = text(tree);
    expect(t).toContain("PICTURE");
    expect(t).not.toContain("LIBRARY");
    expect(t).not.toContain("Libraries");
    // The only link left is the user guide's.
    expect(t).toContain("HELP|User guide|›");
    press("down");
    press("down");
    press("down");
    press("select");
    expect(onRow).toHaveBeenCalledWith("signOut");
  });

  it("Back (the key and the platform's) closes, and the platform's Back is consumed", () => {
    const { onClose } = mount();
    expect(back()).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("a key that is not Up, Down or Select asks for nothing", () => {
    const { onRow, onClose } = mount();
    press("left");
    press("menu");
    expect(onRow).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("while something is over it (covered) it takes no key and leaves Back to what is over it", () => {
    const { onRow, onClose } = mount({ covered: true });
    press("select");
    expect(onRow).not.toHaveBeenCalled();
    expect(back()).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("gives its Back handler and its key door back when it goes", () => {
    const { tree } = mount();
    expect(keys.current).not.toBeNull();
    act(() => tree.unmount());
    expect(remove).toHaveBeenCalled();
    expect(keys.current).toBeNull();
  });

  describe("the Screen fit choice", () => {
    const stores = (stored: string | null) => {
      const kv = {
        getItem: jest.fn(async () => stored),
        setItem: jest.fn(async () => undefined),
        removeItem: jest.fn(async () => undefined),
      };
      return { kv };
    };
    const mountHosted = async (stored: string | null) => {
      const s = stores(stored);
      let tree!: ReactTestRenderer;
      await act(async () => {
        tree = create(
          withPreferences(
            <SettingsSheet
              onClose={jest.fn()}
              onRow={jest.fn()}
              keys={keys}
              libraries
            />,
            { fit: s.kv as never },
          ),
        );
      });
      return { tree, ...s };
    };

    it("shows the stored fit, and Select cycles it, saves it, and shows the new value on the row", async () => {
      const { tree, kv } = await mountHosted("edge");
      expect(text(tree)).toContain("Edge");
      // The second row.
      press("down");
      press("select");
      await act(async () => undefined);
      expect(text(tree)).toContain("Safe");
      expect(kv.setItem).toHaveBeenLastCalledWith(
        "stationbreak.screenfit.v1",
        "safe",
      );
      press("select");
      await act(async () => undefined);
      expect(text(tree)).toContain("Edge");
      expect(kv.setItem).toHaveBeenLastCalledWith(
        "stationbreak.screenfit.v1",
        "edge",
      );
      act(() => tree.unmount());
    });

    it("keeps what is on its panel to the safe area of the viewer's screen fit (5% by default, 1.5% on Edge)", async () => {
      for (const [stored, share] of FIT_CASES) {
        const { tree } = await mountHosted(stored);
        const panel = tree.root.findAll(
          (n) =>
            (n.type as unknown) === "View" &&
            flatStyle(n.props.style).position === "absolute",
        )[0];
        const style = flatStyle(panel.props.style);
        const [side, edge] = marginsAt(share);
        expect(style.paddingLeft).toBe(side);
        expect([style.paddingTop, style.paddingBottom]).toEqual([edge, edge]);
        act(() => tree.unmount());
      }
    });
  });

  describe("the Appearance choice", () => {
    const mountThemed = async (stored: string | null) => {
      const kv = {
        getItem: jest.fn(async () => stored),
        setItem: jest.fn(async () => undefined),
        removeItem: jest.fn(async () => undefined),
      };
      let tree!: ReactTestRenderer;
      await act(async () => {
        tree = create(
          withPreferences(
            <SettingsSheet
              onClose={jest.fn()}
              onRow={jest.fn()}
              keys={keys}
              libraries
            />,
            { theme: kv as never },
          ),
        );
      });
      return { tree, kv };
    };
    const panelStyle = (tree: ReactTestRenderer) =>
      flatStyle(
        tree.root.findAll(
          (n) =>
            (n.type as unknown) === "View" &&
            flatStyle(n.props.style).position === "absolute",
        )[0].props.style,
      );

    it("shows the stored appearance, and Select cycles it, saves it, and shows the new value on the row", async () => {
      const { tree, kv } = await mountThemed("light");
      expect(text(tree)).toContain("Light");
      press("select");
      await act(async () => undefined);
      expect(text(tree)).toContain("Dark");
      expect(kv.setItem).toHaveBeenLastCalledWith(
        "stationbreak.guidetheme.v1",
        "dark",
      );
      press("select");
      await act(async () => undefined);
      expect(text(tree)).toContain("Light");
      expect(kv.setItem).toHaveBeenLastCalledWith(
        "stationbreak.guidetheme.v1",
        "light",
      );
      act(() => tree.unmount());
    });

    it("draws the sheet in the palette of the appearance: Fire's warm ink in Dark and its paper in Light", async () => {
      const dark = await mountThemed(null);
      expect(panelStyle(dark.tree).backgroundColor).toBe(
        GUIDE_COLORS.dark.sheet,
      );
      act(() => dark.tree.unmount());
      const light = await mountThemed("light");
      expect(panelStyle(light.tree).backgroundColor).toBe(
        GUIDE_COLORS.light.sheet,
      );
      const colours = JSON.stringify(light.tree.toJSON());
      expect(colours).toContain(GUIDE_COLORS.light.textPrimary);
      expect(colours).not.toContain(GUIDE_COLORS.dark.textPrimary);
      act(() => light.tree.unmount());
    });
  });

  describe("the channel-change choice", () => {
    it("shows the stored style, and Select cycles it, saves it, and shows the new value on the row", async () => {
      const kv = {
        getItem: jest.fn(async () => "snow"),
        setItem: jest.fn(async () => undefined),
        removeItem: jest.fn(async () => undefined),
      };
      let tree!: ReactTestRenderer;
      await act(async () => {
        tree = create(
          withPreferences(
            <SettingsSheet
              onClose={jest.fn()}
              onRow={jest.fn()}
              keys={keys}
              libraries
            />,
            { change: kv as never },
          ),
        );
      });
      expect(text(tree)).toContain("Static");
      // The third row.
      press("down");
      press("down");
      press("select");
      await act(async () => undefined);
      expect(text(tree)).toContain("Stand-by card");
      expect(kv.setItem).toHaveBeenLastCalledWith(
        "stationbreak.channelchange.v1",
        "stan",
      );
      press("select");
      await act(async () => undefined);
      expect(text(tree)).toContain("Static");
      expect(kv.setItem).toHaveBeenLastCalledWith(
        "stationbreak.channelchange.v1",
        "snow",
      );
      act(() => tree.unmount());
    });
  });

  describe('a long label beside a value (device check: "When changing channel" ran into "Stand-by card" and was clipped)', () => {
    it("at both fits, the longest label wraps beside the longest value: the label takes what is left (flex 1) with a gap before the value, the value keeps its size, and nothing is cut to one line", async () => {
      for (const [stored] of FIT_CASES) {
        let tree!: ReactTestRenderer;
        await act(async () => {
          tree = create(
            withFit(
              <SettingsSheet
                onClose={jest.fn()}
                onRow={jest.fn()}
                keys={keys}
                libraries
              />,
              stored,
            ),
          );
        });
        const label = tree.root.find(
          (n) =>
            (n.type as unknown) === "Text" &&
            [n.props.children].flat(Infinity).join("") ===
              "When changing channel",
        );
        const value = tree.root.find(
          (n) =>
            (n.type as unknown) === "Text" &&
            [n.props.children].flat(Infinity).join("") === "Stand-by card",
        );
        const l = flatStyle(label.props.style);
        const v = flatStyle(value.props.style);
        expect(l.flex).toBe(1);
        expect(l.marginRight as number).toBeGreaterThan(0);
        expect(v.flexShrink).toBe(0);
        // Neither is cut to one line: both may wrap or grow.
        expect(label.props.numberOfLines).toBeUndefined();
        expect(value.props.numberOfLines).toBeUndefined();
        // Their row centres them and does not push them apart with space-between (which left no gap when they did not fit).
        const row = tree.root.find(
          (n) =>
            (n.type as unknown) === "View" &&
            flatStyle(n.props.style).flexDirection === "row" &&
            n.findAll((c) => c === label).length > 0,
        );
        expect(flatStyle(row.props.style).justifyContent).toBeUndefined();
        expect(flatStyle(row.props.style).alignItems).toBe("center");
        act(() => tree.unmount());
      }
    });

    it("the row's width does not depend on the fit (the panel's inner width is the same), so the same wrap holds at Safe and at Edge", () => {
      const s = (px: number) => px;
      const safe = leftPanelStyle(
        s,
        safeInsets(1920, 1080, "safe"),
        GUIDE_COLORS.dark,
      );
      const edge = leftPanelStyle(
        s,
        safeInsets(1920, 1080, "edge"),
        GUIDE_COLORS.dark,
      );
      expect(safe.width - safe.paddingLeft - safe.paddingRight).toBe(
        edge.width - edge.paddingLeft - edge.paddingRight,
      );
    });
  });
});

describe("SettingsSheet: Family Mode", () => {
  const fam = (over: Partial<FamilyView> = {}): FamilyView => ({
    known: true,
    enabled: false,
    pinSet: true,
    cap: "kids",
    ...over,
  });
  const down = (n: number) => {
    for (let i = 0; i < n; i++) press("down");
  };
  // Rows with Library: appearance, screenFit, channelChange, familyMode, familyCap, changePin, libraries, update, signOut.

  it("has no Family Mode group without a lock", () => {
    const { tree } = mount();
    expect(text(tree)).not.toContain("FAMILY MODE");
  });

  it("shows the group, On or Off, the three cap words, and the OK hint of the row under the D-pad", () => {
    const { tree } = mount({
      family: fam({ pinSet: false }),
      onFamily: jest.fn(),
    });
    const t = text(tree);
    expect(t).toContain("FAMILY MODE");
    expect(t).toContain("Channels up to");
    expect(t).toContain("Tots|Kids|Teens");
    expect(t).toContain("Off");
    expect(t).not.toContain("Change PIN");
    down(3);
    expect(hintLine(tree)).toContain("OK Set a PIN");
  });

  it("OK on Family Mode and a cap step with Left and Right ask the app, and nothing else changes", () => {
    const onFamily = jest.fn();
    const { tree, onRow } = mount({ family: fam(), onFamily });
    down(3);
    press("select");
    expect(onFamily).toHaveBeenLastCalledWith({ kind: "turnOn" });
    down(1);
    press("right");
    expect(onFamily).toHaveBeenLastCalledWith({ kind: "cap", cap: "family" });
    press("left");
    expect(onFamily).toHaveBeenCalledTimes(2);
    expect(onRow).not.toHaveBeenCalled();
    expect(text(tree)).toContain("Change PIN");
  });

  it("Left and Right do nothing on a row that is not Family Mode's", () => {
    const onFamily = jest.fn();
    mount({ family: fam(), onFamily });
    press("right");
    press("left");
    expect(onFamily).not.toHaveBeenCalled();
  });

  it("while it is on, Libraries, Update library, Sign out and User guide say Turn off Family Mode first and do nothing on OK", () => {
    const onFamily = jest.fn();
    const { tree, onRow } = mount({ family: fam({ enabled: true }), onFamily });
    expect(text(tree).split("Turn off Family Mode first")).toHaveLength(5);
    down(5);
    press("select");
    down(1);
    press("select");
    down(1);
    press("select");
    expect(onRow).not.toHaveBeenCalled();
    // The user guide is the sheet's own screen: its address is not shown.
    down(1);
    press("select");
    expect(text(tree)).not.toContain("stationbreak.tv/guide");
    // The look rows still work.
    expect(onFamily).not.toHaveBeenCalled();
  });

  it("with it off those rows are live", () => {
    const { tree, onRow } = mount({ family: fam(), onFamily: jest.fn() });
    expect(text(tree)).not.toContain("Turn off Family Mode first");
    down(6);
    press("select");
    expect(onRow).toHaveBeenCalledWith("libraries");
  });

  // The sheet as the app changes its view while it is open: the same sheet, new props.
  const remount = (
    tree: ReactTestRenderer,
    over: Partial<React.ComponentProps<typeof SettingsSheet>>,
    handlers: { onClose: jest.Mock; onRow: jest.Mock },
  ) =>
    act(() => {
      tree.update(
        <SettingsSheet
          onClose={handlers.onClose}
          onRow={handlers.onRow}
          keys={keys}
          libraries
          {...over}
        />,
      );
    });

  it("with focus on Change PIN, Family Mode turning on takes the row away: OK asks nothing (never the PIN pad), and the focus moves to the cap", () => {
    const onFamily = jest.fn();
    const { tree, onClose, onRow } = mount({ family: fam(), onFamily });
    down(5);
    remount(
      tree,
      { family: fam({ enabled: true }), onFamily },
      { onClose, onRow },
    );
    expect(text(tree)).not.toContain("Change PIN");
    press("select");
    expect(onFamily).not.toHaveBeenCalledWith({
      kind: "pin",
      purpose: "change",
    });
    expect(onRow).not.toHaveBeenCalled();
    // The focus is on the cap now: Right steps it through the PIN (the mode is on), and Up and Down move from there.
    press("right");
    expect(onFamily).toHaveBeenLastCalledWith({
      kind: "capWithPin",
      cap: "family",
    });
    press("up");
    press("select");
    expect(onFamily).toHaveBeenLastCalledWith({
      kind: "pin",
      purpose: "turnOff",
    });
  });

  it("OK on the cap with the mode on goes through the PIN, from the sheet", () => {
    const onFamily = jest.fn();
    mount({ family: fam({ enabled: true }), onFamily });
    down(4);
    press("select");
    expect(onFamily).toHaveBeenCalledWith({
      kind: "capWithPin",
      cap: "family",
    });
  });

  it("with the view not read (known false) OK on Family Mode asks the turn-off PIN, as Fire does, and the rows that could sidestep stay off", () => {
    const onFamily = jest.fn();
    const { onRow, tree } = mount({
      family: fam({ known: false, enabled: true, pinSet: false }),
      onFamily,
    });
    expect(text(tree).split("Turn off Family Mode first")).toHaveLength(5);
    down(3);
    expect(hintLine(tree)).toContain("OK Turn off");
    press("right");
    press("left");
    expect(onFamily).not.toHaveBeenCalled();
    press("select");
    expect(onFamily).toHaveBeenCalledTimes(1);
    expect(onFamily).toHaveBeenCalledWith({ kind: "pin", purpose: "turnOff" });
    down(1);
    press("select");
    press("right");
    expect(onFamily).toHaveBeenCalledTimes(1);
    down(1);
    press("select");
    down(1);
    press("select");
    expect(onRow).not.toHaveBeenCalled();
  });

  it("a Family Mode row's OK never reaches onRow when the view goes while the sheet is open", () => {
    const onFamily = jest.fn();
    const { tree, onClose, onRow } = mount({ family: fam(), onFamily });
    down(3);
    remount(tree, { family: undefined, onFamily }, { onClose, onRow });
    press("select");
    expect(onRow).not.toHaveBeenCalledWith("familyMode");
    expect(onRow).not.toHaveBeenCalledWith("familyCap");
    expect(onRow).not.toHaveBeenCalledWith("changePin");
    expect(onFamily).not.toHaveBeenCalled();
  });

  it("takes no key while something is over it", () => {
    const onFamily = jest.fn();
    const { onRow, onClose } = mount({
      family: fam(),
      onFamily,
      covered: true,
    });
    down(3);
    press("select");
    press("right");
    press("up");
    expect(onFamily).not.toHaveBeenCalled();
    expect(onRow).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("Left and Right do nothing on the rows Family Mode has switched off", () => {
    const onFamily = jest.fn();
    mount({ family: fam({ enabled: true }), onFamily });
    // Libraries, Update library and Sign out.
    down(5);
    for (let i = 0; i < 3; i++) {
      press("left");
      press("right");
      down(1);
    }
    expect(onFamily).not.toHaveBeenCalled();
  });

  it("help well: says the focused Family Mode row's explainer and follows the focus; empty on a row with none", () => {
    const { tree } = mount({ family: fam(), onFamily: jest.fn() });
    expect(text(tree)).not.toContain("Keeps this TV");
    down(3);
    expect(text(tree)).toContain("Keeps this TV to the channels of its cap.");
    down(1);
    expect(text(tree)).toContain("Channels 1 to 33. Changing the cap");
    const spoken = tree.root.findAll(
      (n) =>
        (n.type as unknown) === "Text" && n.props["aria-live"] === "polite",
    );
    expect(spoken).toHaveLength(1);
    expect(spoken[0].props["aria-label"]).toMatch(/^Channels up to, Tots\./);
  });

  it("help well: a locked row shows the locked note in the well as well as under the row", () => {
    const { tree } = mount({
      family: fam({ enabled: true }),
      onFamily: jest.fn(),
    });
    down(5);
    const t = text(tree).split("|");
    expect(
      t.filter((x) => x === "Turn off Family Mode first").length,
    ).toBeGreaterThan(2);
  });

  it("the rows are a clipped window the sheet moves itself: the help well and the hints are outside it, so they are always on screen", () => {
    const { tree } = mount({ family: fam(), onFamily: jest.fn() });
    const inside = (id: string, label: string) =>
      tree.root
        .find((n) => n.props.testID === id)
        .findAll(
          (n) =>
            (n.type as unknown) === "Text" && n.children.join("") === label,
        ).length;
    expect(inside("settings-rows", "Sign out")).toBe(1);
    expect(inside("settings-rows", "Close")).toBe(0);
    expect(
      flatStyle(
        tree.root.find((n) => n.props.testID === "settings-rows").props.style,
      ),
    ).toMatchObject({ overflow: "hidden" });
    down(3);
    expect(
      inside(
        "settings-rows",
        "Keeps this TV to the channels of its cap. Turning it off needs your PIN.",
      ),
    ).toBe(0);
    expect(text(tree)).toContain("Keeps this TV");
  });

  it("the rows get the height the title and the foot leave, so a well that grows past two lines never overlaps them", () => {
    const { tree } = mount({ family: fam(), onFamily: jest.fn() });
    const byId = (id: string) =>
      tree.root.find((n) => n.props.testID === id && n.props.onLayout);
    const lay = (id: string, height: number) =>
      act(() => {
        byId(id).props.onLayout({ nativeEvent: { layout: { height } } });
      });
    const rowsStyle = () =>
      flatStyle(
        tree.root.find((n) => n.props.testID === "settings-rows").props.style,
      );
    lay("settings-inner", 1000);
    lay("settings-title", 100);
    lay("settings-foot", 160);
    expect(rowsStyle()).toMatchObject({ height: 740 });
    // The well grows to four lines: the rows give up the room.
    lay("settings-foot", 300);
    expect(rowsStyle()).toMatchObject({ height: 600 });
  });

  it("traces the measured heights at each focus (debug builds print it; the fields are whole numbers or -1)", () => {
    (traceFields as jest.Mock).mockClear();
    const { tree } = mount({ family: fam(), onFamily: jest.fn() });
    const lay = (id: string, height: number) =>
      act(() => {
        tree.root
          .find((n) => n.props.testID === id && n.props.onLayout)
          .props.onLayout({ nativeEvent: { layout: { height } } });
      });
    lay("settings-inner", 972);
    lay("settings-title", 53);
    lay("settings-foot", 190);
    down(3);
    const last = (traceFields as jest.Mock).mock.calls.at(-1);
    expect(last?.[0]).toBe("settings:lay");
    expect(last?.[1]).toMatchObject({
      row: 3,
      inner: 972,
      title: 53,
      foot: 190,
      rows: 729,
    });
    for (const v of Object.values(last?.[1] as Record<string, number>)) {
      expect(Number.isInteger(v)).toBe(true);
    }
  });

  it("the sheet moves its own content to keep the focused row in the window, whatever the platform does", () => {
    const { tree } = mount({ family: fam(), onFamily: jest.fn() });
    const lay = (id: string, height: number) =>
      act(() => {
        tree.root
          .find((n) => n.props.testID === id && n.props.onLayout)
          .props.onLayout({ nativeEvent: { layout: { height } } });
      });
    const place = (testID: string, y: number, height: number) =>
      act(() => {
        tree.root
          .find((n) => n.props.testID === testID && n.props.onLayout)
          .props.onLayout({ nativeEvent: { layout: { y, height } } });
      });
    lay("settings-inner", 486);
    lay("settings-title", 26);
    lay("settings-foot", 114);
    lay("settings-content", 553);
    // The Account group is the content's last 82 px: its flag, then Sign out.
    place("settings-group-Account", 400, 82);
    place("settings-row-signOut", 41, 41);
    const moved = () =>
      flatStyle(
        tree.root.find((n) => n.props.testID === "settings-content").props
          .style,
      ).transform;
    expect(moved()).toEqual([{ translateY: -0 }]);
    // Down to Sign out: the window (486 - 26 - 114 = 346) moves so the group's flag and the row are inside it: 482 - 346 = 136.
    down(8);
    expect(moved()).toEqual([{ translateY: -136 }]);
    // The well grows to four lines (foot 114 to 134): the window shrinks and the offset follows, the row never under the foot.
    lay("settings-foot", 134);
    expect(moved()).toEqual([{ translateY: -156 }]);
  });

  it("a locked note the bottom edge would cut is scrolled clear of the fade, the focused row staying in view (#711)", () => {
    const { tree } = mount({
      family: fam({ enabled: true, pinSet: true }),
      onFamily: jest.fn(),
      libraries: true,
    });
    const node = (id: string) =>
      tree.root.find((n) => n.props.testID === id && n.props.onLayout);
    const lay = (n: ReactTestRenderer["root"], layout: object) =>
      act(() => {
        n.props.onLayout({ nativeEvent: { layout } });
      });
    lay(node("settings-group-Family Mode"), { y: 200, height: 160 });
    lay(node("settings-row-familyMode"), { y: 30, height: 60 });
    lay(node("settings-group-Library"), { y: 360, height: 200 });
    lay(node("settings-row-update"), { y: 100, height: 100 });
    // Update library's note is at 360 + 100 + 60 = 520 to 550 in a content of 600.
    const note = node("settings-row-update").find(
      (n) => n.props.onLayout !== undefined && n.props.children === LOCKED_NOTE,
    );
    lay(note, { y: 60, height: 30 });
    lay(node("settings-title"), { height: 0 });
    lay(node("settings-foot"), { height: 0 });
    lay(node("settings-content"), { height: 600 });
    down(3);
    // A window of 540 would cut the note: the content moves on until it stands above the fade (550 + 18 - 540).
    lay(node("settings-inner"), { height: 540 });
    expect(flatStyle(node("settings-content").props.style).transform).toEqual([
      { translateY: -28 },
    ]);
  });

  it("the update line the bottom edge would cut is scrolled clear of the fade too (#711)", () => {
    const { tree } = mount({
      family: fam(),
      onFamily: jest.fn(),
      libraries: true,
      updateLine: "Updated just now",
    });
    const node = (id: string) =>
      tree.root.find((n) => n.props.testID === id && n.props.onLayout);
    const lay = (n: ReactTestRenderer["root"], layout: object) =>
      act(() => {
        n.props.onLayout({ nativeEvent: { layout } });
      });
    lay(node("settings-group-Family Mode"), { y: 200, height: 160 });
    lay(node("settings-row-familyMode"), { y: 30, height: 60 });
    lay(node("settings-group-Library"), { y: 360, height: 200 });
    lay(node("settings-row-update"), { y: 100, height: 100 });
    // Update library's note is at 360 + 100 + 60 = 520 to 550 in a content of 600.
    const note = node("settings-row-update").find(
      (n) =>
        n.props.onLayout !== undefined &&
        n.props.children === "Updated just now",
    );
    lay(note, { y: 60, height: 30 });
    lay(node("settings-title"), { height: 0 });
    lay(node("settings-foot"), { height: 0 });
    lay(node("settings-content"), { height: 600 });
    down(3);
    // A window of 540 would cut the note: the content moves on until it stands above the fade (550 + 18 - 540).
    lay(node("settings-inner"), { height: 540 });
    expect(flatStyle(node("settings-content").props.style).transform).toEqual([
      { translateY: -28 },
    ]);
  });

  it("the edge fades show only on the edges with more beyond them, and are decorative", () => {
    const { tree } = mount({ family: fam(), onFamily: jest.fn() });
    const lay = (id: string, props: object) =>
      act(() => {
        tree.root
          .find((n) => n.props.testID === id && n.props.onLayout)
          .props.onLayout({ nativeEvent: { layout: props } });
      });
    const fade = (edge: string) =>
      tree.root.findAll((n) => n.props.testID === `settings-fade-${edge}`);
    // Not measured yet: nothing to fade.
    expect(fade("top")).toHaveLength(0);
    expect(fade("bottom")).toHaveLength(0);
    lay("settings-inner", { height: 486 });
    lay("settings-title", { height: 26 });
    lay("settings-foot", { height: 94 });
    lay("settings-content", { height: 553 });
    // Window 366, content 553, offset 0: more below only.
    expect(fade("top")).toHaveLength(0);
    expect(fade("bottom").length).toBeGreaterThan(0);
    expect(fade("bottom")[0].props.pointerEvents).toBe("none");
    expect(fade("bottom")[0].props["aria-hidden"]).toBe(true);
    expect(fade("bottom")[0].props.importantForAccessibility).toBe(
      "no-hide-descendants",
    );
    // A short content: none.
    lay("settings-content", { height: 300 });
    expect(fade("bottom")).toHaveLength(0);
    expect(fade("top")).toHaveLength(0);
  });
});

describe("the values and keys at the end of a row (Fire `ChoiceValue`, `KeyCap`)", () => {
  const rowOf = (tree: ReactTestRenderer, id: string) =>
    tree.root.find((n) => n.props.testID === `settings-row-${id}`);
  const dots = (tree: ReactTestRenderer, id: string) =>
    rowOf(tree, id)
      .findAll((n) => n.props["aria-hidden"] === true)
      .flatMap((n) => n.children as ReactTestRenderer["root"][])
      .map((c) => flatStyle(c.props.style))
      // The dots only: the row of them is the one with no size of its own.
      .filter((st) => st.width !== undefined);

  it("a choice row shows one dot for each of its values, the chosen one filled", () => {
    const { tree } = mount();
    for (const id of ["appearance", "screenFit", "channelChange"]) {
      const shown = dots(tree, id);
      expect(shown).toHaveLength(2);
      // The first value is chosen at the start (Dark, Safe, Stand-by card): the first dot is filled, the second only outlined.
      expect(shown[0].backgroundColor).toBeDefined();
      expect(shown[1].backgroundColor).toBeUndefined();
    }
  });

  it("an action row ends in the round OK key cap, and a link row has a chevron instead", () => {
    const { tree } = mount();
    const hasOk = (id: string) =>
      rowOf(tree, id)
        .findAll((n) => (n.type as unknown) === "Text")
        .some((n) => n.children.join("") === "OK");
    expect(hasOk("update")).toBe(true);
    expect(hasOk("signOut")).toBe(true);
    expect(hasOk("libraries")).toBe(false);
    expect(hasOk("appearance")).toBe(false);
  });
});

describe("SettingsSheet: Fire's row looks (GuideSettingsSheet.kt, CapRow.kt at 2bb2001c)", () => {
  const family: FamilyView = {
    known: true,
    enabled: false,
    pinSet: true,
    // The middle cap, worded "Kids".
    cap: "family",
  };
  const s = scaleFor(Dimensions.get("window").width);
  const textNode = (tree: ReactTestRenderer, words: string) =>
    tree.root.find(
      (n) =>
        (n.type as unknown) === "Text" &&
        [n.props.children].flat(Infinity).join("") === words,
    );
  const styleOf = (tree: ReactTestRenderer, words: string) =>
    flatStyle(textNode(tree, words).props.style);
  const lineOf = (tree: ReactTestRenderer, id: string) =>
    flatStyle(
      tree.root
        .find(
          (n) =>
            (n.type as unknown) === "View" &&
            n.props.testID === `settings-row-${id}`,
        )
        .findAll((n) => (n.type as unknown) === "View")[1].props.style,
    );

  it("draws a link's chevron in the secondary colour", () => {
    const { tree } = mount({ libraries: false });
    expect(styleOf(tree, "\u203A").color).toBe(GUIDE_COLORS.dark.textSecondary);
  });

  it("rings the focused row 3 dp wide, with no fill, in the room Fire's padding gives", () => {
    const { tree } = mount();
    const row = lineOf(tree, "appearance");
    expect(row.borderWidth).toBe(s(6));
    expect(row.borderColor).toBe(GUIDE_COLORS.dark.focusFill);
    expect(row.backgroundColor).toBeUndefined();
    // 6 by 10 dp less the ring.
    expect(row.paddingVertical).toBe(s(6));
    expect(row.paddingHorizontal).toBe(s(14));
  });

  it("draws the cap as Fire's segmented row: the chosen word filled, the others on the page colour", () => {
    const { tree } = mount({ family, onFamily: jest.fn() });
    const segment = (word: string) => {
      let node = textNode(tree, word).parent!;
      while ((node.type as unknown) !== "View") node = node.parent!;
      return flatStyle(node.props.style);
    };
    const { textPrimary, page } = GUIDE_COLORS.dark;
    expect(segment("Kids").backgroundColor).toBe(textPrimary);
    expect(styleOf(tree, "Kids").color).toBe(page);
    for (const word of ["Tots", "Teens"]) {
      expect(segment(word).backgroundColor).toBe(page);
      expect(styleOf(tree, word).color).toBe(textPrimary);
    }
    expect(segment("Tots").borderRadius).toBe(s(12));
    // The label does not fill the row, so the words follow it; 4 dp above and below, less the ring.
    expect(styleOf(tree, "Channels up to").flex).toBeUndefined();
    expect(styleOf(tree, "Channels up to").flexShrink).toBe(1);
    expect(lineOf(tree, "familyCap").paddingVertical).toBe(s(2));
  });

  it("dims the cap row and fills no word until the lock is known", () => {
    const { tree } = mount({
      family: { ...family, known: false },
      onFamily: jest.fn(),
    });
    for (const words of ["Channels up to", "Tots", "Kids", "Teens"]) {
      expect(styleOf(tree, words).opacity).toBe(0.7);
    }
  });
});

it("marks the title and each section flag as a heading, the flag said in its own case (Fire `SectionFlag`)", () => {
  const { tree } = mount();
  const headings = tree.root.findAll(
    (n) => (n.type as unknown) === "Text" && n.props.role === "heading",
  );
  expect(headings.length).toBeGreaterThan(1);
  expect(headings[0].props.children).toBe("Settings");
  for (const flag of headings.slice(1)) {
    expect(flag.props.children).toBe(flag.props["aria-label"].toUpperCase());
  }
});
