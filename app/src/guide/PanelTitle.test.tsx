// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import React from "react";
import { StyleSheet } from "react-native";
import { act, create } from "react-test-renderer";
import { LOGO_PLATE } from "../layout/guideTheme";
import { PanelTitle, TITLE_BLOCK_HEIGHT } from "./PanelTitle";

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

type Logo = ReturnType<typeof picture> | null;

function mount(logo: Logo, plated = false) {
  let tree!: ReturnType<typeof create>;
  const element = (l: Logo) => (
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
  const open = (width: number) =>
    act(() => {
      block().props.onLayout(layout(width));
    });
  const loaded = () =>
    act(() => {
      // Vega decodes to the view's size and reports that, so the event's numbers are never used.
      image().props.onLoad({
        nativeEvent: { source: { width: 1, height: 1 } },
      });
    });
  const failed = () =>
    act(() => {
      image().props.onError({});
    });
  // Whether the text title is hidden from a screen reader, which is when it has given way to the logo.
  const textGone = () =>
    host(
      (n) => n.props.importantForAccessibility === "no-hide-descendants",
    ).some((n) => n.props.testID === undefined);
  return {
    tree,
    block,
    image,
    open,
    loaded,
    failed,
    textGone,
    host,
    update: (l: Logo) => act(() => tree.update(element(l))),
  };
}

describe("PanelTitle", () => {
  test("sets the text title as Fire's: SemiBold, tracked -0.015 em", () => {
    const title = mount(null).tree.root.find(
      (n) =>
        (n.type as unknown) === "Text" &&
        n.children.join("") === "A Synthetic Show",
    );
    const style = StyleSheet.flatten(title.props.style);
    expect(style.letterSpacing).toBeCloseTo(56 * -0.015);
    expect(style.fontFamily).toContain("SemiBold");
  });

  test("holds the text title in a block of fixed height, named for a screen reader", () => {
    const t = mount(null);
    expect(t.block().props.accessibilityLabel).toBe("A Synthetic Show");
    expect(t.block().props.style.height).toBe(TITLE_BLOCK_HEIGHT);
    expect(t.host((n) => n.props.testID === "panel-logo")).toHaveLength(0);
    expect(JSON.stringify(t.tree.toJSON())).toContain("A Synthetic Show");
  });

  test("a logo is drawn at its own header's size, scaled to fit, whatever the image view reports", () => {
    const t = mount(picture(4000, 100));
    t.open(1000);
    expect(t.image().props.source).toEqual({ uri: URI });
    expect(t.image().props.style).toEqual({ width: 700, height: 17.5 });
    t.loaded();
    expect(t.image().props.style).toEqual({ width: 700, height: 17.5 });
    const small = mount(picture(50, 20));
    small.open(1000);
    expect(small.image().props.style).toEqual({ width: 50, height: 20 });
  });

  test("the text title stays until the logo has loaded, so one that never loads leaves it", () => {
    const t = mount(picture(300, 90));
    t.open(1000);
    expect(t.textGone()).toBe(false);
    t.loaded();
    expect(t.textGone()).toBe(true);
  });

  test("the image is hidden from a screen reader (the block says the title)", () => {
    const t = mount(picture(300, 90));
    t.open(1000);
    expect(t.image().props.accessible).toBe(false);
  });

  test("on the Light theme the logo sits on the dark plate, with its padding in the box", () => {
    const t = mount(picture(100, 400), true);
    t.open(1000);
    const plate = t.host((n) => n.props.testID === "panel-logo")[0];
    expect(plate.props.style.backgroundColor).toBe(LOGO_PLATE);
    // Room: the block less 2 * 12.
    expect(t.image().props.style.height).toBe(TITLE_BLOCK_HEIGHT - 24);
    const dark = mount(picture(100, 400));
    dark.open(1000);
    expect(
      dark.host((n) => n.props.testID === "panel-logo")[0].props.style
        .backgroundColor,
    ).toBeUndefined();
  });

  test("a logo that goes leaves the text", () => {
    const t = mount(picture(300, 90));
    t.open(1000);
    t.loaded();
    t.update(null);
    expect(t.host((n) => n.props.testID === "panel-logo")).toHaveLength(0);
    expect(t.textGone()).toBe(false);
  });

  test("a logo that fails, even after loading, gives the text back", () => {
    const t = mount(picture(300, 90));
    t.open(1000);
    t.loaded();
    t.failed();
    expect(t.textGone()).toBe(false);
  });

  test("a logo that comes back after none must load again before it replaces the text", () => {
    const t = mount(picture(300, 90));
    t.open(1000);
    t.loaded();
    t.update(null);
    t.update(picture(300, 90));
    expect(t.textGone()).toBe(false);
  });
});
