// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import React from "react";
import { Animated } from "react-native";
import { act, create } from "react-test-renderer";
import { LOGO_PLATE } from "../layout/guideTheme";
import { LOGO_FADE_MS, PanelTitle, TITLE_BLOCK_HEIGHT } from "./PanelTitle";

// The panel's title block (Fire `PanelTitle`): the text title, or the logo that stands for it, in one fixed-height block. Synthetic data.

const URI = "data:image/png;base64,iVBORwECAw==";
const picture = (width: number, height: number) => ({
  uri: URI,
  width,
  height,
});
const layout = (width: number) => ({
  nativeEvent: { layout: { width, height: 20, x: 0, y: 0 } },
});

function mount(logo: ReturnType<typeof picture> | null, plated = false) {
  let tree!: ReturnType<typeof create>;
  const element = (l: ReturnType<typeof picture> | null) => (
    <PanelTitle
      title="A Synthetic Show"
      logo={l}
      plated={plated}
      s={(px) => px}
      color="#fff"
      fontSize={56}
    />
  );
  act(() => {
    tree = create(element(logo));
  });
  const host = (match: (n: { props: Record<string, unknown> }) => boolean) =>
    tree.root.findAll((n) => typeof n.type === "string" && match(n));
  const block = () =>
    host((n) => n.props.accessibilityLabel === "A Synthetic Show")[0];
  const image = () => host((n) => n.props.source !== undefined)[0];
  const logoView = () => host((n) => n.props.testID === "panel-logo")[0];
  const text = () =>
    host((n) => n.props.importantForAccessibility !== undefined)[0];
  const open = (width: number) =>
    act(() => block().props.onLayout(layout(width)));
  const load = () =>
    act(() => image().props.onLoad({ nativeEvent: { source: {} } }));
  const fail = () => act(() => image().props.onError({}));
  return {
    tree,
    block,
    image,
    logoView,
    text,
    open,
    load,
    fail,
    host,
    update: (l: ReturnType<typeof picture> | null) =>
      act(() => tree.update(element(l))),
  };
}

// The text title is what is seen and read while its opacity is 1 (`toJSON` resolves the interpolation).
const textOpacity = (t: ReturnType<typeof mount>) =>
  t.text().props.style.opacity;

describe("PanelTitle", () => {
  test("holds the text title in a block of fixed height, named for a screen reader", () => {
    const t = mount(null);
    expect(t.block().props.accessibilityLabel).toBe("A Synthetic Show");
    expect(t.block().props.style.height).toBe(TITLE_BLOCK_HEIGHT);
    expect(t.logoView()).toBeUndefined();
    expect(JSON.stringify(t.tree.toJSON())).toContain("A Synthetic Show");
  });

  test.each([
    ["wide", picture(4000, 100), { width: 700, height: 17.5 }],
    ["tall", picture(100, 214), { width: 50, height: 107 }],
    ["small", picture(50, 20), { width: 50, height: 20 }],
  ])(
    "a %s logo has its box from its own size before it loads",
    (_n, logo, box) => {
      const t = mount(logo);
      t.open(1000);
      expect(t.image().props.source).toEqual({ uri: URI });
      expect(t.image().props.style).toEqual(box);
      expect(t.image().props.accessible).toBe(false);
    },
  );

  test("the text stays until the logo has loaded, then cross-fades out", () => {
    const fade = jest.spyOn(Animated, "timing");
    const asked = () => fade.mock.calls[fade.mock.calls.length - 1]![1];
    const t = mount(null);
    t.open(1000);
    t.update(picture(200, 50));
    expect(asked().toValue).toBe(0);
    expect(textOpacity(t)).toBe(1);
    expect(t.logoView().props.style.opacity).toBe(0);
    expect(t.text().props.importantForAccessibility).toBe("auto");
    t.load();
    expect(asked()).toMatchObject({ toValue: 1, duration: LOGO_FADE_MS });
    expect(t.text().props.importantForAccessibility).toBe(
      "no-hide-descendants",
    );
    t.update(null);
    expect(asked().toValue).toBe(0);
    fade.mockRestore();
  });

  test("a logo held from the start takes the text's place at once on load", () => {
    const fade = jest.spyOn(Animated, "timing");
    const t = mount(picture(200, 50));
    t.open(1000);
    t.load();
    expect(fade.mock.calls[fade.mock.calls.length - 1]![1]).toMatchObject({
      toValue: 1,
      duration: 0,
    });
    fade.mockRestore();
  });

  test("a logo that fails, even after loading, gives the text back", () => {
    const t = mount(picture(200, 50));
    t.open(1000);
    t.load();
    t.fail();
    expect(t.text().props.importantForAccessibility).toBe("auto");
  });

  test("a logo that comes back after none must load again before it replaces the text", () => {
    const t = mount(picture(200, 50));
    t.open(1000);
    t.load();
    t.update(null);
    t.update(picture(200, 50));
    expect(t.text().props.importantForAccessibility).toBe("auto");
  });

  test("on the Light theme the logo sits on the dark plate, with its padding in the box", () => {
    const t = mount(picture(100, 400), true);
    t.open(1000);
    expect(t.logoView().props.style.backgroundColor).toBe(LOGO_PLATE);
    // Room: 107 - 2 * 12 tall.
    expect(t.image().props.style.height).toBe(TITLE_BLOCK_HEIGHT - 24);
    const dark = mount(picture(4000, 400), false);
    dark.open(1000);
    expect(dark.logoView().props.style.backgroundColor).toBeUndefined();
  });
});
