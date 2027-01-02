// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { Dimensions, StyleSheet, Text } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { markInitialsOf } from "../marks/markInitials";
import type { RowView } from "./actionsRow";
import { TrackPickerSheet } from "./TrackPickerSheet";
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

describe("what a screen reader hears as focus moves (Fire's buttons and rows take real focus)", () => {
  // The unseen live region's words (`SpokenFocus`).
  const voice = (r: ReactTestRenderer) =>
    r.root.find(
      (n) =>
        typeof n.type === "string" &&
        n.props["aria-live"] === "polite" &&
        n.props["aria-label"] !== undefined,
    ).props["aria-label"];

  it("says the banner's button it lands on", () => {
    const banner = (focused: "live" | "last") => (
      <TuneBanner
        banner={card}
        nowMs={0}
        row={{
          buttons: [
            { key: "live", focused: focused === "live" },
            { key: "last", focused: focused === "last" },
          ],
          chips: [],
          transcoding: false,
          picker: null,
        }}
      />
    );
    let r: ReactTestRenderer | undefined;
    act(() => {
      r = create(banner("live"));
    });
    expect(voice(r!)).toBe("Live");
    act(() => r!.update(banner("last")));
    expect(voice(r!)).toBe("Last");
    act(() => r!.unmount());
  });

  it("says the picker's row it lands on", () => {
    const sheet = (focus: number) => (
      <TrackPickerSheet
        s={(px) => px}
        left={0}
        bottom={0}
        picker={{
          kind: "audio",
          heading: false,
          focus,
          rows: [
            { label: "English", current: true, pause: false },
            { label: "French", current: false, pause: false },
          ],
        }}
      />
    );
    let r: ReactTestRenderer | undefined;
    act(() => {
      r = create(sheet(0));
    });
    expect(voice(r!)).toBe("English, playing now");
    act(() => r!.update(sheet(1)));
    expect(voice(r!)).toBe("French");
    act(() => r!.unmount());
  });
});

it("gives the progress line Fire's semantics, outside the live region", () => {
  const on = (label: "now" | "upNext", nowMs: number) => (
    <TuneBanner
      banner={{ ...card, label, title: "A Show", startMs: 0, endMs: 1_800_000 }}
      nowMs={nowMs}
    />
  );
  let r: ReactTestRenderer | undefined;
  act(() => {
    r = create(on("now", 480_000));
  });
  const bar = () =>
    r!.root.findAll(
      (n) => typeof n.type === "string" && n.props.role === "progressbar",
    );
  const region = () =>
    r!.root.find(
      (n) =>
        typeof n.type === "string" &&
        n.props.accessibilityLiveRegion === "polite",
    );
  expect(bar()[0].props).toMatchObject({
    accessible: true,
    "aria-label": "22 minutes left",
    "aria-valuemin": 0,
    "aria-valuemax": 100,
    "aria-valuenow": 27,
  });
  expect(region().findAll((n) => n.props.role === "progressbar")).toEqual([]);
  // The minute's tick moves the line and leaves what is announced alone.
  act(() => r!.update(on("now", 540_000)));
  expect(bar()[0].props["aria-label"]).toBe("21 minutes left");
  expect(region().props.accessibilityLabel).toBe(
    "05 Toons, A Show, 22 minutes left",
  );
  act(() => r!.update(on("upNext", 0)));
  expect(bar()).toEqual([]);
  act(() => r!.unmount());
});

it("lights one button of the Select banner in amber, and none while a picker is open over it", () => {
  const chip = {
    key: "audio" as const,
    name: "Audio",
    value: "English",
    failed: false,
    focusable: true,
    focused: true,
  };
  const row = {
    buttons: [{ key: "info" as const, focused: false }],
    chips: [chip],
    transcoding: false,
    picker: null,
  };
  const lit = (picker: RowView["picker"]) => {
    let r: ReactTestRenderer | undefined;
    act(() => {
      r = create(
        <TuneBanner banner={card} nowMs={0} row={{ ...row, picker }} />,
      );
    });
    const marks = r!.root.findAll(
      (n) =>
        (n.type as unknown) === "View" && n.props.testID === "banner-focus",
    ).length;
    act(() => r!.unmount());
    return marks;
  };
  expect(lit(null)).toBe(1);
  expect(lit({ kind: "audio", rows: [], focus: 0, heading: false })).toBe(0);
});
