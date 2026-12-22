// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import React from "react";
import { StyleSheet, type TextStyle } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { Guide } from "./Guide";
import { runEngine } from "../runEngine";

// Family Mode switches the menu's Channels item off (Fire `KIDS_LOCKED_ROWS`): Select does nothing and the focused one says why.
// Settings, where it is turned off, is never locked. Synthetic days.

let mockKeys:
  ((e: { eventType: string; eventKeyAction: number }) => void) | null = null;
jest.mock(
  "@amazon-devices/react-native-kepler",
  () => ({
    useTVEventHandler: (
      h: (e: { eventType: string; eventKeyAction: number }) => void,
    ) => {
      mockKeys = h;
    },
  }),
  { virtual: true },
);

const NOW = Date.UTC(2026, 10, 12, 20, 0, 0);
const RUN = runEngine({
  librarySize: 400,
  nowMs: BigInt(NOW),
  offsetMinutes: 0,
  clock: () => 0,
});

function mount(lockedMenu?: readonly ("channels" | "settings" | "exit")[]) {
  const onMenu = jest.fn();
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <Guide
        days={RUN.days}
        nowMs={NOW}
        describe={() => null}
        onTune={jest.fn()}
        onClose={jest.fn()}
        onMenu={onMenu}
        lockedMenu={lockedMenu}
      />,
    );
  });
  return { tree, onMenu };
}
const key = (eventType: string) =>
  act(() => {
    mockKeys?.({ eventType, eventKeyAction: 0 });
  });
const text = (tree: ReactTestRenderer) => JSON.stringify(tree.toJSON());

describe("Guide with menu items Family Mode has switched off", () => {
  it("Select on a locked Channels does nothing and the note shows under the rows", () => {
    const { tree, onMenu } = mount(["channels"]);
    key("menu");
    key("down");
    expect(text(tree)).toContain("Turn off Family Mode first");
    // Fire draws it with `guideProse`: a 1.2x line.
    const note = StyleSheet.flatten(
      tree.root.findAll(
        (n) =>
          (n.type as unknown) === "Text" &&
          n.children.join("") === "Turn off Family Mode first",
      )[0].props.style,
    ) as TextStyle;
    expect(note.lineHeight).toBe(note.fontSize! * 1.2);
    key("select");
    expect(onMenu).not.toHaveBeenCalled();
  });

  it("dims a locked row, focused or not, and no other", () => {
    const { tree } = mount(["channels"]);
    key("menu");
    const opacity = (name: string) =>
      (
        StyleSheet.flatten(
          tree.root.findAll(
            (n) =>
              (n.type as unknown) === "Text" && n.children.join("") === name,
          )[0].props.style,
        ) as TextStyle
      ).opacity;
    expect([opacity("Channels"), opacity("Settings")]).toEqual([0.55, 1]);
  });

  it("Settings is never locked, and the note goes when the focus leaves the locked item", () => {
    const { tree, onMenu } = mount(["channels"]);
    key("menu");
    key("down");
    key("down");
    expect(text(tree)).not.toContain("Turn off Family Mode first");
    key("select");
    expect(onMenu).toHaveBeenCalledWith("settings");
  });

  it("with nothing locked, Channels works and there is no note", () => {
    const { tree, onMenu } = mount();
    key("menu");
    key("down");
    expect(text(tree)).not.toContain("Turn off Family Mode first");
    key("select");
    expect(onMenu).toHaveBeenCalledWith("channels");
  });
});
