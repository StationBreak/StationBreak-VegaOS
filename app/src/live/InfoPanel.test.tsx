import React from "react";
import { ScrollView } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { ItemDetails } from "@stationbreak/core";
import { InfoPanel, type OverviewStep } from "./InfoPanel";
import type { TuneBannerData } from "./TuneBanner";

const BANNER = {
  channel: 5,
  name: "Movies",
  title: "A Film",
  episode: "1995",
  filmYear: true,
  startMs: new Date(2026, 0, 1, 20, 0).getTime(),
  endMs: new Date(2026, 0, 1, 20, 30).getTime(),
} as TuneBannerData;

const DETAILS = {
  overview: "What happens.",
  productionYear: 1995,
  genres: ["Drama", "Crime"],
  runtime: 7_080_000n,
} as unknown as ItemDetails;

async function mount(
  load?: () => Promise<ItemDetails | null>,
  banner: TuneBannerData = BANNER,
) {
  const stepRef: React.MutableRefObject<OverviewStep | null> = {
    current: null,
  };
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(
      <InfoPanel banner={banner} itemId="a" load={load} stepRef={stepRef} />,
    );
  });
  return { tree, stepRef, shown: () => JSON.stringify(tree.toJSON()) };
}

describe("InfoPanel (Fire ProgramInfoOverlay)", () => {
  it("shows the banner's words at once, with a skeleton until the server answers", async () => {
    const { shown } = await mount(() => new Promise(() => undefined));
    expect(shown()).toContain("05 · Movies");
    expect(shown()).toContain("A Film");
    expect(shown()).toContain("8:00 – 8:30 PM");
    expect(shown()).toContain("Loading details");
    expect(shown()).toContain("Back to close");
  });

  it("adds the overview, year, genres and runtime when they come", async () => {
    const { shown } = await mount(() => Promise.resolve(DETAILS));
    expect(shown()).toContain("1995 · Drama, Crime · 118 min");
    expect(shown()).toContain("What happens.");
    expect(shown()).not.toContain("Loading details");
  });

  it("says a film's year once, on the details line (Fire: an episode line for episodes only)", async () => {
    const { shown } = await mount(() => Promise.resolve(DETAILS));
    expect(shown()).toContain("1995 · Drama");
    expect(shown()).not.toContain('"1995"');
    // Before the details, and with none, there is no year: Fire's `year` is the details' alone.
    const none = await mount(() => Promise.resolve(null));
    expect(none.shown()).not.toContain("1995");
    const episode = await mount(undefined, {
      ...BANNER,
      episode: "S1 E2 · Pilot",
      filmYear: undefined,
    });
    expect(episode.shown()).toContain("S1 E2 · Pilot");
  });

  it.each([
    ["none", () => Promise.resolve(null)],
    ["a failure", () => Promise.reject(new Error("synthetic"))],
  ])("says nothing more on %s: no skeleton, no error", async (_name, load) => {
    const { shown } = await mount(load);
    expect(shown()).not.toContain("Loading details");
    expect(shown()).toContain("Back to close");
  });

  it("steps an overview that does not all show, stopping at its ends; one that fits takes no key", async () => {
    const { tree, stepRef } = await mount(() => Promise.resolve(DETAILS));
    const scroll = tree.root.findByType(ScrollView);
    const sized = (view: number, content: number) => {
      scroll.props.onLayout({ nativeEvent: { layout: { height: view } } });
      scroll.props.onContentSizeChange(0, content);
    };
    sized(100, 100);
    expect(stepRef.current?.(true)).toBe(false);
    const to = jest
      .spyOn(scroll.instance as ScrollView, "scrollTo")
      .mockImplementation(() => undefined);
    const faded = () =>
      ["top", "bottom"].filter(
        (edge) =>
          tree.root.findAll((n) => n.props.testID === `info-fade-${edge}`)
            .length > 0,
      );
    expect(faded()).toEqual([]);
    act(() => sized(100, 130));
    // More below only, then more above only once stepped to the end (Fire `fadeClippedEdges`).
    expect(faded()).toEqual(["bottom"]);
    act(() => {
      expect(stepRef.current?.(true)).toBe(true);
    });
    expect(faded()).toEqual(["top"]);
    expect(stepRef.current?.(true)).toBe(true);
    act(() => {
      expect(stepRef.current?.(false)).toBe(true);
    });
    expect(faded()).toEqual(["bottom"]);
    expect(to.mock.calls.map((c) => (c[0] as { y: number }).y)).toEqual([
      30, 30, 0,
    ]);
  });
});
