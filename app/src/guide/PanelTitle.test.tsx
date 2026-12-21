// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import React from "react";
import { act, create } from "react-test-renderer";
import { LOGO_PLATE } from "../layout/guideTheme";
import { PanelTitle, TITLE_BLOCK_HEIGHT } from "./PanelTitle";

// The panel's title block (Fire `PanelTitle`): the text title, or the logo that stands for it, in one fixed-height block. Synthetic data.

const URI = "data:image/png;base64,iVBORwECAw==";
const layout = (width: number) => ({
  nativeEvent: { layout: { width, height: 20, x: 0, y: 0 } },
});

function mount(logo: string | null, plated = false) {
  let tree!: ReturnType<typeof create>;
  const element = (l: string | null) => (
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
  const open = (width: number, natural?: { width: number; height: number }) =>
    act(() => {
      block().props.onLayout(layout(width));
      if (natural) image().props.onLoad({ nativeEvent: { source: natural } });
    });
  return {
    tree,
    block,
    image,
    open,
    host,
    update: (l: string | null) => act(() => tree.update(element(l))),
  };
}

describe("PanelTitle", () => {
  test("holds the text title in a block of fixed height, named for a screen reader", () => {
    const t = mount(null);
    expect(t.block().props.accessibilityLabel).toBe("A Synthetic Show");
    expect(t.block().props.style.height).toBe(TITLE_BLOCK_HEIGHT);
    expect(t.host((n) => n.props.testID === "panel-logo")).toHaveLength(0);
    expect(JSON.stringify(t.tree.toJSON())).toContain("A Synthetic Show");
  });

  test("a logo is drawn scaled to fit the block and 70% of the panel, never larger", () => {
    const t = mount(URI);
    t.open(1000, { width: 4000, height: 100 });
    expect(t.image().props.source).toEqual({ uri: URI });
    expect(t.image().props.style).toEqual({ width: 700, height: 17.5 });
    t.open(1000, { width: 50, height: 20 });
    expect(t.image().props.style).toEqual({ width: 50, height: 20 });
  });

  test("the image is hidden from a screen reader (the block says the title)", () => {
    const t = mount(URI);
    expect(t.image().props.accessible).toBe(false);
  });

  test("on the Light theme the logo sits on the dark plate, with its padding in the box", () => {
    const t = mount(URI, true);
    t.open(1000, { width: 100, height: 400 });
    const plate = t.host((n) => n.props.testID === "panel-logo")[0];
    expect(plate.props.style.backgroundColor).toBe(LOGO_PLATE);
    // Room: 107 - 2 * 12 tall.
    expect(t.image().props.style.height).toBe(TITLE_BLOCK_HEIGHT - 24);
    const dark = mount(URI, false);
    dark.open(1000, { width: 4000, height: 400 });
    expect(
      dark.host((n) => n.props.testID === "panel-logo")[0].props.style
        .backgroundColor,
    ).toBeUndefined();
  });

  test("a logo with no size yet stays unseen, and a logo that goes leaves the text", () => {
    const t = mount(URI);
    t.open(1000);
    const plate = t.host((n) => n.props.testID === "panel-logo")[0];
    expect(plate.props.style.opacity).toBe(0);
    t.update(null);
    expect(t.host((n) => n.props.testID === "panel-logo")).toHaveLength(0);
  });
});
