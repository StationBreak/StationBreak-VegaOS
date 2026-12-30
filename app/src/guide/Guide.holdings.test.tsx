// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import React from "react";
import { canonicalId, CollectionNames } from "@stationbreak/core";
import { customSource } from "@stationbreak/core/src/engine/lineup/lineup";
import { Src, rules } from "@stationbreak/core/src/testing/snapshots";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { DAY_START, MIN, dayOf } from "../live/liveFixtures";
import { Guide } from "./Guide";
import { PanelBody } from "./PanelBody";
import { holdingsOfDay } from "./holdings";

// The channel box's holdings lines (Fire `followHoldings`, `ChannelHoldingsLines`). Synthetic channels and titles.

type KeyEvent = { eventType: string; eventKeyAction: number };
let mockKeys: ((e: KeyEvent) => void) | null = null;
jest.mock("@amazon-devices/react-native-kepler", () => ({
  useTVEventHandler: (h: (e: KeyEvent) => void) => {
    mockKeys = h;
  },
}));
jest.mock("../debugTrace", () => ({
  trace: jest.fn(),
  errorClass: () => "error",
}));
jest.mock("./holdings", () => ({
  ...jest.requireActual("./holdings"),
  holdingsOfDay: jest.fn(),
}));

const read = holdingsOfDay as jest.Mock;
const HELD = {
  hours: 3,
  days: null,
  titleCount: 2,
  homeTo: true,
  names: ["A synthetic title"],
  more: 1,
};

let tree: ReactTestRenderer;
beforeEach(() => {
  jest.useFakeTimers();
  read.mockReset().mockResolvedValue(HELD);
});
afterEach(() => {
  act(() => tree.unmount());
  jest.useRealTimers();
});

const press = (eventType: string) => {
  act(() => mockKeys?.({ eventType, eventKeyAction: 0 }));
  act(() => mockKeys?.({ eventType, eventKeyAction: 1 }));
};
const rest = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
const words = () =>
  tree.root
    .findAll((n) => (n.type as unknown) === "Text")
    .map((n) => [n.props.children].flat(Infinity).join(""));

function onColumn(): void {
  const days = [40, 41].map((number) => {
    const base = dayOf(number, [[0, 60, "a", 0]]);
    const source = { kind: "starter", recipeKey: "little-farm" };
    return { ...base, channel: { ...base.channel, source } };
  }) as unknown as React.ComponentProps<typeof Guide>["days"];
  act(() => {
    tree = create(
      <Guide
        days={days}
        nowMs={DAY_START + 10 * MIN}
        describe={() => null}
        onTune={jest.fn()}
        onClose={jest.fn()}
        dayEndMs={DAY_START + 1440 * MIN}
      />,
    );
  });
  press("left");
}

describe("Guide channel box holdings", () => {
  it("shows what the channel holds once the focus has rested on it", async () => {
    onColumn();
    await rest(199);
    expect(read).not.toHaveBeenCalled();
    await rest(1);
    expect(words()).toEqual(
      expect.arrayContaining([
        "3 hours of programmes \u00B7 2 titles",
        "Home to:",
        "A synthetic title + 1 more",
      ]),
    );
  });

  it("drops them at once when the focus moves to another channel", async () => {
    onColumn();
    await rest(200);
    read.mockReturnValue(new Promise(() => undefined));
    press("down");
    expect(words()).not.toContain("Home to:");
  });

  it("reads nothing for a channel left before the rest is over", async () => {
    onColumn();
    await rest(100);
    press("right");
    await rest(200);
    expect(read).not.toHaveBeenCalled();
  });

  it("waits the rest again on coming back", async () => {
    onColumn();
    await rest(200);
    press("down");
    press("up");
    expect(words()).not.toContain("Home to:");
    await rest(200);
    expect(words()).toContain("Home to:");
  });

  // The box's body has `room` dp, and each slot the height given.
  const layout = async (heights: Record<string, number>) =>
    act(async () => {
      for (const [key, height] of Object.entries(heights)) {
        tree.root
          .findAll((n) => n.props.testID === `panel-slot-${key}`)[0]
          .props.onLayout({ nativeEvent: { layout: { height } } });
      }
    });

  const measureRoom = () =>
    act(() => {
      const fire = (id: string, layout: object) =>
        tree.root
          .findAll((n) => n.props.testID === id && n.props.onLayout)[0]
          .props.onLayout({ nativeEvent: { layout } });
      fire("panel-hint", { height: 40 });
      fire("guide-grid", { y: 600 });
    });

  const shown = (slots: readonly string[]) =>
    slots.filter(
      (key) =>
        tree.root.findAll((n) => n.props.testID === `panel-slot-${key}`)[0]
          .props.accessibilityElementsHidden === false,
    );

  it.each([
    ["everything", 1, ["identity", "tags", "onNow", "hours", "list"]],
    ["all but the list", 5000, ["identity", "tags", "onNow", "hours"]],
  ])("keeps %s when there is room for it", async (_name, list, kept) => {
    onColumn();
    await rest(200);
    // The room is measured from the grid and the hint row; a tall list is what cannot fit.
    measureRoom();
    await layout({
      identity: 1,
      tags: 1,
      onNow: 1,
      hours: 1,
      list: list as number,
    });
    expect(shown(["identity", "tags", "onNow", "hours", "list"])).toEqual(kept);
  });

  it.each([
    [3, ["identity", "tags", "onNow"]],
    [2, ["identity", "tags"]],
  ])(
    "gives its lines up in Fire's order: with room for %i equal lines, the first of them stay",
    async (lines, kept) => {
      onColumn();
      await rest(200);
      measureRoom();
      const height = Math.floor(
        tree.root.findByType(PanelBody).props.room / lines,
      );
      const slots = ["identity", "tags", "onNow", "hours", "list"];
      await layout(Object.fromEntries(slots.map((key) => [key, height])));
      expect(shown(slots)).toEqual(kept);
    },
  );

  it("says nothing of a channel whose holdings could not be read", async () => {
    read.mockRejectedValue(new Error("synthetic"));
    onColumn();
    await rest(200);
    expect(words().join()).not.toContain("of programmes");
  });
});

it("names a custom channel's collection from the library (Fire `firstPlaysRow`)", async () => {
  const id = canonicalId("c".repeat(32));
  const base = dayOf(40, [[0, 60, "a", 0]]);
  const source = customSource(rules([Src.collection(id)], {}));
  const days = [
    { ...base, channel: { ...base.channel, source } },
  ] as unknown as React.ComponentProps<typeof Guide>["days"];
  const library = {
    snapshot: { items: [], series: new Map() },
    collectionNames: new CollectionNames(new Map([[id, "Synthetic set"]])),
  } as unknown as React.ComponentProps<typeof Guide>["library"];
  act(() => {
    tree = create(
      <Guide
        days={days}
        nowMs={DAY_START + 10 * MIN}
        describe={() => null}
        library={library}
        onTune={jest.fn()}
        onClose={jest.fn()}
        dayEndMs={DAY_START + 1440 * MIN}
      />,
    );
  });
  press("left");
  await rest(0);
  expect(words()).toContain("Collections: Synthetic set");
});

it("names a whole library by the server's name, read as the guide opens (Fire `firstPlaysRow`)", async () => {
  const id = canonicalId("d".repeat(32));
  const base = dayOf(40, [[0, 60, "a", 0]]);
  const source = customSource(rules([Src.library(id)], {}));
  const days = [
    { ...base, channel: { ...base.channel, source } },
  ] as unknown as React.ComponentProps<typeof Guide>["days"];
  const library = {
    snapshot: { items: [], series: new Map() },
    collectionNames: new CollectionNames(new Map()),
  } as unknown as React.ComponentProps<typeof Guide>["library"];
  const read = jest.fn().mockResolvedValue([{ id, name: "Synthetic shelf" }]);
  act(() => {
    tree = create(
      <Guide
        days={days}
        nowMs={DAY_START + 10 * MIN}
        describe={() => null}
        library={library}
        libraries={read}
        onTune={jest.fn()}
        onClose={jest.fn()}
        dayEndMs={DAY_START + 1440 * MIN}
      />,
    );
  });
  press("left");
  await rest(0);
  expect(words().join()).toContain("Synthetic shelf");
  expect(read).toHaveBeenCalledTimes(1);
});
