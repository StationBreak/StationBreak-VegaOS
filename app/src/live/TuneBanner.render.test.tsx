// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { Dimensions, StyleSheet, Text } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { markInitialsOf } from "../marks/markInitials";
import { TuneBanner, type TuneBannerData } from "./TuneBanner";

const card: TuneBannerData = {
  channel: 5,
  name: "Toons",
  markKey: "toons",
  title: null,
  episode: null,
  meta: null,
  startMs: null,
  endMs: null,
  label: null,
  next: null,
};

function words(banner: TuneBannerData, choosing = false): string {
  let r: ReactTestRenderer | undefined;
  act(() => {
    r = create(<TuneBanner banner={banner} nowMs={0} choosing={choosing} />);
  });
  const said = r!.root
    .findAllByType(Text)
    .map((t) => [t.props.children].flat().join(""))
    .join("|");
  act(() => r!.unmount());
  return said;
}

describe("the banner of a card with no show to name", () => {
  it("names the channel beside its number, as Fire's ChannelBanner does, mark or no mark", () => {
    expect(words(card)).toContain("05|Toons");
  });

  it("is not used for a programme whose title is unknown", () => {
    expect(words({ ...card, label: "now" })).not.toContain("Toons");
  });

  it("is what a flip in hand shows, whatever is on the channel", () => {
    const said = words({ ...card, label: "tuningIn", title: "A Show" }, true);
    expect(said).toContain("05|Toons");
    expect(said).not.toContain("A Show");
  });
});

it("draws the mark in Fire's 50 by 28 dp box", () => {
  let r: ReactTestRenderer | undefined;
  act(() => {
    r = create(<TuneBanner banner={card} nowMs={0} />);
  });
  const [mark] = r!.root.findAll((node) => node.props.markKey === "toons");
  const { box } = mark.props;
  const { width } = Dimensions.get("window");
  expect(box).toEqual({
    width: Math.round((100 * width) / 1920),
    height: Math.round((56 * width) / 1920),
  });
  act(() => r!.unmount());
});

it("gives every line of the banner Fire's line height, the size of its type", () => {
  let r: ReactTestRenderer | undefined;
  act(() => {
    r = create(
      <TuneBanner
        banner={{ ...card, label: "now", title: "A Show", meta: "22 min left" }}
        nowMs={0}
      />,
    );
  });
  // The mark's initials are the shared mark's own.
  const lines = r!.root
    .findAllByType(Text)
    .filter((t) => t.props.children !== markInitialsOf(card.name))
    .map((t) => StyleSheet.flatten(t.props.style))
    .filter((style) => style.fontSize !== undefined);
  expect(lines.length).toBeGreaterThan(3);
  for (const style of lines) expect(style.lineHeight).toBe(style.fontSize);
  act(() => r!.unmount());
});
