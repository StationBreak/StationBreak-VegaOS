// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { StyleSheet } from "react-native";
import { act } from "react-test-renderer";
import { GUIDE_COLORS } from "../layout/guideTheme";
import { StanStand } from "../stan/StanHost";
import type { StanCue } from "../stan/stanCues";
import { DOZE_AFTER_MS } from "../stan/useDoze";
import { SET_COLORS } from "../layout/setTheme";
import { SetLookContext, SetupButton, SetupField } from "./SetupFrame";
import { SetupSlate } from "./SetupSlate";
import { mount } from "./testing";

const mockKeys: Array<() => void> = [];
jest.mock("@amazon-devices/react-native-kepler", () => ({
  ...jest.requireActual("@amazon-devices/react-native-kepler"),
  useTVEventHandler: (handler: () => void) => {
    mockKeys.push(handler);
  },
}));

// Fire's `DozeTimer` and `dozes`: asleep after a minute with no key, unless busy.
describe("a setup screen's dozing Stan (Fire's DozeTimer)", () => {
  const LINE: StanCue = { mood: "idle", line: "HELLO" };
  const shown = (tree: ReturnType<typeof mount>) =>
    tree.root.findByType(StanStand).props.cue as StanCue;
  const wait = (ms: number) =>
    act(() => {
      jest.advanceTimersByTime(ms);
    });
  const screen = (cue: StanCue) => (
    <SetupSlate stage="corner" cue={cue}>
      {null}
    </SetupSlate>
  );
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("dozes with no bubble after a minute, and a key wakes him for another minute", () => {
    const tree = mount(screen(LINE));
    wait(DOZE_AFTER_MS - 1);
    expect(shown(tree)).toEqual(LINE);
    wait(1);
    expect(shown(tree)).toEqual({ mood: "dozing", line: null });
    act(() => mockKeys[mockKeys.length - 1]());
    expect(shown(tree)).toEqual(LINE);
    wait(DOZE_AFTER_MS);
    expect(shown(tree).mood).toBe("dozing");
    act(() => tree.unmount());
  });

  it("wakes for a new cue, and never dozes while busy", () => {
    const tree = mount(screen(LINE));
    wait(DOZE_AFTER_MS);
    const busy: StanCue = { mood: "busy", line: "WORKING" };
    act(() => tree.update(screen(busy)));
    expect(shown(tree)).toEqual(busy);
    wait(10 * DOZE_AFTER_MS);
    expect(shown(tree)).toEqual(busy);
    act(() => tree.unmount());
  });
});

// Fire's `FocusStyle`: a focused button fills with the accent and takes ink text; at rest it has an edge.
describe("a setup button's focus (Fire's FocusStyle)", () => {
  const style = (node: { props: { style?: unknown } }) =>
    StyleSheet.flatten(node.props.style as never) as Record<string, unknown>;

  it("is short when compact, at rest, weighted and focused alike (Fire SourceTabs)", () => {
    for (const emphasis of [false, true]) {
      const tree = mount(
        <SetupButton
          label="Test"
          compact
          emphasis={emphasis}
          onPress={() => undefined}
        />,
      );
      const button = () =>
        tree.root.find(
          (n) =>
            n.props.role === "button" && typeof n.props.onFocus === "function",
        );
      const height = () => {
        const s = style(button());
        return Number(s.paddingVertical) + Number(s.borderWidth);
      };
      const rest = height();
      act(() => (button().props.onFocus as () => void)());
      expect(height()).toBe(rest);
      const full = mount(
        <SetupButton label="Full" onPress={() => undefined} />,
      );
      const long = style(
        full.root.find(
          (n) =>
            n.props.role === "button" && typeof n.props.onFocus === "function",
        ),
      );
      expect(rest).toBeLessThan(
        Number(long.paddingVertical) + Number(long.borderWidth),
      );
      act(() => tree.unmount());
      act(() => full.unmount());
    }
  });

  it("rests on a line, fills with the accent when focused, and keeps its edge when it loses focus", () => {
    const tree = mount(<SetupButton label="Test" onPress={() => undefined} />);
    const button = () =>
      tree.root.find(
        (n) =>
          n.props.role === "button" && typeof n.props.onFocus === "function",
      );
    const colors = GUIDE_COLORS.dark;
    expect(style(button()).borderColor).toBe(colors.line);
    expect(style(button()).backgroundColor).toBe(colors.card);
    act(() => (button().props.onFocus as () => void)());
    expect(style(button()).backgroundColor).toBe(colors.focusFill);
    const label = tree.root.findAll(
      (n) =>
        (
          StyleSheet.flatten(n.props.style as never) as
            { color?: string } | undefined
        )?.color === colors.focusText,
    );
    expect(label.length).toBeGreaterThan(0);
    act(() => (button().props.onBlur as () => void)());
    expect(style(button()).backgroundColor).toBe(colors.card);
    act(() => tree.unmount());
  });

  it("the screen's main button has the heavier cream edge at rest", () => {
    const tree = mount(
      <SetupButton label="Get started" onPress={() => undefined} emphasis />,
    );
    const button = tree.root.find(
      (n) => n.props.role === "button" && typeof n.props.onFocus === "function",
    );
    expect(style(button).borderColor).toBe(GUIDE_COLORS.dark.textPrimary);
    expect(style(button).borderWidth).toBe(2);
    act(() => tree.unmount());
  });

  it("is a pill, as tv-material's ButtonDefaults.ContainerShape, and never grows on focus", () => {
    const tree = mount(<SetupButton label="Test" onPress={() => undefined} />);
    const button = () =>
      tree.root.find(
        (n) =>
          n.props.role === "button" && typeof n.props.onFocus === "function",
      );
    act(() => (button().props.onFocus as () => void)());
    expect(style(button()).borderRadius).toBe(999);
    expect(style(button()).transform).toBeUndefined();
    act(() => tree.unmount());
  });
});

it("tells a screen reader which button is selected", () => {
  const tree = mount(
    <SetupButton label="Test" onPress={() => undefined} selected />,
  );
  const host = tree.root.find(
    (n) => typeof n.type === "string" && n.props.role === "button",
  );
  expect(host.props.accessibilityState).toMatchObject({ selected: true });
  act(() => tree.unmount());
});

// Fire's `SetFocusStyle` and `TvTextField` at cf592f27: a field fill and resting edge, one amber outline with a faint fill.
describe("the controls on The Set's slate", () => {
  const set = SET_COLORS.dark;
  const slate = (node: React.ReactElement) =>
    mount(
      <SetLookContext.Provider value="dark">{node}</SetLookContext.Provider>,
    );
  const flat = (node: { props: { style?: unknown } }) =>
    StyleSheet.flatten(node.props.style as never) as Record<string, unknown>;

  it("a button rests on the field's edge and focuses in amber, with cream text", () => {
    const tree = slate(<SetupButton label="Retry" onPress={() => undefined} />);
    const button = () =>
      tree.root.find(
        (n) =>
          n.props.role === "button" && typeof n.props.onFocus === "function",
      );
    expect(flat(button())).toMatchObject({
      backgroundColor: set.fieldFill,
      borderColor: set.fieldBorder,
      borderWidth: 1,
    });
    act(() => (button().props.onFocus as () => void)());
    expect(flat(button())).toMatchObject({
      backgroundColor: set.focusFill,
      borderColor: set.focusAmber,
      borderWidth: 2,
    });
    act(() => tree.unmount());
  });

  it("a field keeps its fill, takes a 2 dp amber ring and an amber caret", () => {
    const tree = slate(
      <SetupField
        label="Server address"
        hint="For example"
        value=""
        onChangeText={() => undefined}
      />,
    );
    const field = () =>
      tree.root.find(
        (n) =>
          n.props.placeholder !== undefined &&
          typeof n.props.onFocus === "function",
      );
    expect(field().props.selectionColor).toBe(set.focusAmber);
    act(() => (field().props.onFocus as () => void)());
    expect(flat(field())).toMatchObject({
      backgroundColor: set.fieldFill,
      borderColor: set.focusAmber,
      borderWidth: 2,
    });
    act(() => tree.unmount());
  });
});

it("draws the set controls in light where the screen provides light", () => {
  const light = SET_COLORS.light;
  const tree = mount(
    <SetLookContext.Provider value="light">
      <SetupField
        label="Channel name"
        hint="For example"
        value=""
        onChangeText={() => undefined}
      />
    </SetLookContext.Provider>,
  );
  const field = tree.root.find(
    (n) =>
      n.props.placeholder !== undefined &&
      typeof n.props.onFocus === "function",
  );
  expect(StyleSheet.flatten(field.props.style)).toMatchObject({
    backgroundColor: light.fieldFill,
    color: light.textPrimary,
  });
  expect(field.props.selectionColor).toBe(light.focusAmber);
  act(() => tree.unmount());
});
