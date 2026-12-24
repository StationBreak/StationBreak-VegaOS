// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { Text } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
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

function words(banner: TuneBannerData): string {
  let r: ReactTestRenderer | undefined;
  act(() => {
    r = create(<TuneBanner banner={banner} nowMs={0} />);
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
});
