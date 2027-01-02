// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { channelId, type ChannelRules } from "@stationbreak/core";
import { ScrollView } from "react-native";
import React from "react";
import { act, create } from "react-test-renderer";
import * as quietGate from "../input/quietGate";
import { marginsAt, TEST_WINDOW, withFit, withTheme } from "../layout/testing";
import { scaleFor } from "../layout/designScale";
import { runEngine } from "../runEngine";
import { SET_COLORS } from "../layout/setTheme";
import { ChannelPropertiesSheet, statusLine } from "./ChannelPropertiesSheet";
import { ChannelsScreen } from "./ChannelsScreen";
import { channelsKey, openChannels, type ChannelRow } from "./channelsModel";

const mockKeys: ((event: unknown) => void)[] = [];
jest.mock("@amazon-devices/react-native-kepler", () => ({
  useTVEventHandler: (handler: (event: unknown) => void) => {
    mockKeys.push(handler);
  },
}));
jest.mock("@shopify/flash-list", () => ({ FlashList: () => null }));

// The channel properties sheet: who the channel is, its status and its actions. Synthetic data.

const RUN = runEngine({
  librarySize: 400,
  nowMs: BigInt(Date.UTC(2026, 10, 12, 20, 0, 0)),
  offsetMinutes: 0,
  clock: () => 0,
});
const describeAny = () => ({
  title: "A synthetic title",
  seriesName: "A synthetic title",
  kind: "Movie" as const,
  seasonNumber: null,
  episodeNumber: null,
  productionYear: null,
  runtimeMs: null,
});
const NOW_MS = BigInt(Date.UTC(2026, 10, 12, 20, 0, 0));
const CTX = {
  lineup: RUN.lineup,
  hidden: new Map<string, string>(),
  nowMs: NOW_MS,
  boundaryMs: RUN.boundaryMs,
};

const row = (over: Partial<ChannelRow>): ChannelRow => ({
  id: "example",
  number: 100,
  name: "Example",
  group: "on",
  kid: false,
  labels: "",
  optIn: false,
  starter: false,
  custom: false,
  reason: null,
  gettingReady: false,
  shelfReason: null,
  startsAtMs: null,
  leavesAtMs: null,
  hasOverride: false,
  markKey: null,
  ...over,
});

describe("statusLine (Fire `Status`)", () => {
  const since = new Date(2026, 11, 22, 12).getTime();

  it("says when a channel waiting for the next day starts", () => {
    expect(
      statusLine(
        row({ reason: "EmptyToday", startsAtMs: since }),
        since,
        false,
      ),
    ).toContain("not in today's guide: Starts at 12:00 PM");
  });

  it("says since when a channel is on and whether it is in today's guide", () => {
    expect(statusLine(row({}), since, false)).toBe(
      "On since Dec 22, 2026  ·  in today's guide",
    );
    expect(statusLine(row({ reason: "AllExcluded" }), since, false)).toBe(
      "On since Dec 22, 2026  ·  not in today's guide: Everything that fits is excluded",
    );
  });

  it("claims nothing about today's guide for a channel just switched on", () => {
    expect(statusLine(row({}), since, true)).toBe(
      "On since Dec 22, 2026  ·  Getting ready",
    );
  });

  it("never claims a channel with a reason is in today's guide", () => {
    const said = (reason: string) =>
      statusLine(row({ reason }), since, false).split("  \u00B7  ")[1];
    expect(said("HouseholdCollectionsOff")).toBe(
      `not in today's guide: Needs "Use my collections", which is off`,
    );
    expect(said("LibraryNotChosen")).toBe(
      "not in today's guide: Its library isn't chosen on this TV",
    );
    expect(said("AllFilteredOut")).toBe(
      "not in today's guide: Everything that fits is filtered out",
    );
    expect(said("SomethingNewer")).toBe("not in today's guide");
  });

  it("says why a channel is not on, or off", () => {
    expect(
      statusLine(row({ group: "shelf", shelfReason: "optIn" }), since, false),
    ).toBe("Not switched on  ·  Stays off until you switch it on");
    expect(statusLine(row({ group: "off" }), since, false)).toBe(
      "Off  ·  you switched it off",
    );
  });
});

describe("ChannelPropertiesSheet", () => {
  it("shows the channel's number, name, kind and actions, and no About of its own", async () => {
    let screen = openChannels(CTX, []);
    const first = screen.rows[0];
    screen = channelsKey(screen, "OK", CTX).screen;
    // About is the panel's last choice.
    for (let i = 0; i < 9; i++) {
      screen = channelsKey(screen, "down", CTX).screen;
    }
    screen = channelsKey(screen, "OK", CTX).screen;
    expect(screen.about).toBe(first.id);
    let tree!: ReturnType<typeof create>;
    await act(async () => {
      tree = create(
        withTheme(
          <ChannelPropertiesSheet
            screen={screen}
            notes={["A synthetic refusal"]}
            s={(px) => px}
            choiceBox={(_, line) => line}
            day={undefined}
            describe={undefined}
            scroll={{ current: null }}
          />,
          null,
        ),
      );
    });
    const texts = tree.root
      .findAll((n) => (n.type as unknown) === "Text")
      .map((n) => [n.props.children].flat(Infinity).join(""));
    expect(texts).toContain(`CHANNEL ${first.number}`);
    expect(texts).toContain(first.name);
    expect(texts).toContain("LEFTOVERS");
    expect(texts).toContain("Change number");
    expect(texts).toContain("A synthetic refusal");
    expect(texts.some((t) => t.includes("in today's guide"))).toBe(true);
    expect(texts).not.toContain("About this channel");
    expect(texts).toContain("BACK  Return to Channels");
    // The mark stands in the set's logo bay.
    expect(
      tree.root.findAll(
        (n) =>
          (n.type as unknown) === "View" &&
          n.props.style?.backgroundColor === SET_COLORS.dark.logoBay,
      ),
    ).toHaveLength(1);
    act(() => tree.unmount());
  });
});

describe("the sheet on a custom channel", () => {
  it("opens with its ceiling and the Custom tag", async () => {
    const screen = openChannels(CTX, []);
    const id = screen.rows[0].id;
    const planned: typeof CTX.lineup = {
      ...CTX.lineup,
      channels: CTX.lineup.channels.map((c) =>
        c.id.value === id
          ? {
              ...c,
              source: {
                kind: "custom" as const,
                rules: {
                  ...(
                    CTX.lineup.channels.find(
                      (x) => x.source.kind === "starter",
                    )!.source as { rules: ChannelRules }
                  ).rules,
                  maxRating: "PG",
                },
              },
            }
          : c,
      ),
    };
    let tree!: ReturnType<typeof create>;
    await act(async () => {
      tree = create(
        withTheme(
          <ChannelPropertiesSheet
            screen={{ ...screen, about: id, lineup: planned }}
            notes={[]}
            s={(px) => px}
            choiceBox={(_, line) => line}
            day={undefined}
            describe={undefined}
            scroll={{ current: null }}
          />,
          null,
        ),
      );
    });
    const texts = tree.root
      .findAll((n) => (n.type as unknown) === "Text")
      .map((n) => [n.props.children].flat(Infinity).join(""));
    expect(texts).toContain("CUSTOM");
    expect(texts).toContain("TOTS · UP TO PG");
    act(() => tree.unmount());
  });
});

describe("a channel switched on since the screen opened", () => {
  it("is getting ready, with nothing said of today's guide", async () => {
    const screen = openChannels(CTX, []);
    const id = screen.rows[0].id;
    const rows = screen.rows.map((r) =>
      r.id === id ? { ...r, gettingReady: true } : r,
    );
    let tree!: ReturnType<typeof create>;
    await act(async () => {
      tree = create(
        withTheme(
          <ChannelPropertiesSheet
            screen={{ ...screen, about: id, rows }}
            notes={[]}
            s={(px) => px}
            choiceBox={(_, line) => line}
            day={undefined}
            describe={undefined}
            scroll={{ current: null }}
          />,
          null,
        ),
      );
    });
    const status = tree.root
      .findAll((n) => (n.type as unknown) === "Text")
      .map((n) => [n.props.children].flat(Infinity).join(""))
      .find((t) => t.startsWith("On since"));
    expect(status).toContain("Getting ready");
    act(() => tree.unmount());
  });
});

describe("the Channels screen", () => {
  it("opens the sheet when the remote picks About this channel", async () => {
    let tree!: ReturnType<typeof create>;
    await act(async () => {
      tree = create(
        withTheme(
          <ChannelsScreen
            ctx={CTX}
            choices={[]}
            onSave={jest.fn()}
            onReset={jest.fn()}
            onHousehold={jest.fn()}
            onWatch={jest.fn()}
            onClose={jest.fn()}
          />,
          null,
        ),
      );
    });
    const sheet = () =>
      tree.root.findAll((n) => n.props.testID === "channel-properties");
    const press = (eventType: string) =>
      act(() => mockKeys[mockKeys.length - 1]({ eventType }));
    press("select");
    // About is the panel's last choice.
    for (let i = 0; i < 9; i++) press("down");
    expect(sheet()).toHaveLength(0);
    press("select");
    expect(sheet().length).toBeGreaterThan(0);
    // The set: the sheet's ground, and one lamp bar on the focused choice (Fire `channelsFocus`).
    const root = tree.root.find(
      (n) =>
        (n.type as unknown) === "View" &&
        n.props.testID === "channel-properties",
    );
    expect(
      root.findAll(
        (n) =>
          (n.type as unknown) === "View" &&
          [n.props.style]
            .flat(2)
            .some((st) => st?.backgroundColor === SET_COLORS.dark.sheetTop),
      ),
    ).toHaveLength(1);
    expect(
      root.findAll(
        (n) => (n.type as unknown) === "View" && n.props.testID === "lamp",
      ),
    ).toHaveLength(1);
    act(() => tree.unmount());
  });
});

describe("the sheet opened from the guide", () => {
  async function open(
    onClose: () => void,
    onWatch: () => void,
    about = openChannels(CTX, []).rows[0].id,
    fit: "edge" | null = null,
    live = false,
    days = () => RUN.days,
  ) {
    let tree!: ReturnType<typeof create>;
    await act(async () => {
      tree = create(
        withFit(
          <ChannelsScreen
            ctx={CTX}
            choices={[]}
            about={about}
            days={live ? days : undefined}
            describe={live ? describeAny : undefined}
            onSave={jest.fn()}
            onReset={jest.fn()}
            onHousehold={jest.fn()}
            onWatch={onWatch}
            onClose={onClose}
          />,
          fit,
        ),
      );
    });
    return tree;
  }
  const send = (eventType: string, eventKeyAction = 0) =>
    act(() => mockKeys[mockKeys.length - 1]({ eventType, eventKeyAction }));

  it("is drawn alone, and says Back returns to the guide", async () => {
    const tree = await open(jest.fn(), jest.fn());
    const texts = tree.root
      .findAll((n) => (n.type as unknown) === "Text")
      .map((n) => [n.props.children].flat(Infinity).join(""));
    expect(texts).toContain("BACK  Return to the guide");
    expect(texts).not.toContain("Channels");
    act(() => tree.unmount());
  });

  it("ignores the repeats of the OK that opened it, and takes the next press", async () => {
    let at = 0;
    jest.spyOn(quietGate, "monotonicMs").mockImplementation(() => at);
    const onWatch = jest.fn();
    const tree = await open(jest.fn(), onWatch);
    for (at = 500; at <= 2000; at += 500) send("select");
    expect(onWatch).not.toHaveBeenCalled();
    send("select", 1);
    send("select");
    expect(onWatch).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
  });

  it("ends the screen when the channel is no longer there", async () => {
    const onClose = jest.fn();
    const tree = await open(onClose, jest.fn(), "no:such");
    expect(onClose).toHaveBeenCalled();
    expect(tree.root.findAll((n) => (n.type as unknown) === "Text")).toEqual(
      [],
    );
    act(() => tree.unmount());
  });

  // Fire `sheetGround`: the safe inset, never under the 16 dp gutter, on a sheet of 364 dp outside it, with its edge line.
  it.each([
    [null, 0.05],
    ["edge", 0.015],
  ] as const)("keeps Fire's width under the %s fit", async (fit, share) => {
    const s = scaleFor(TEST_WINDOW.width);
    const outer = Math.max(marginsAt(share)[0], s(32));
    const tree = await open(jest.fn(), jest.fn(), undefined, fit);
    const root = tree.root.find(
      (n) =>
        (n.type as unknown) === "View" &&
        n.props.testID === "channel-properties",
    );
    const sheet = Object.assign(
      {},
      ...[(root.children[0] as typeof root).props.style].flat(2),
    );
    expect(sheet.width).toBe(s(728) + outer);
    expect(sheet.paddingRight).toBe(outer);
    expect(sheet.paddingLeft).toBe(s(32));
    expect(sheet.borderLeftWidth).toBe(s(2));
    act(() => tree.unmount());
  });

  it("on the list too, a held OK opens the sheet and takes none of the choices it opened", async () => {
    let at = 0;
    jest.spyOn(quietGate, "monotonicMs").mockImplementation(() => at);
    const onWatch = jest.fn();
    let tree!: ReturnType<typeof create>;
    await act(async () => {
      tree = create(
        withTheme(
          <ChannelsScreen
            ctx={CTX}
            choices={[]}
            onSave={jest.fn()}
            onReset={jest.fn()}
            onHousehold={jest.fn()}
            onWatch={onWatch}
            onClose={jest.fn()}
          />,
          null,
        ),
      );
    });
    for (at = 0; at <= 2000; at += 500) send("select");
    const texts = tree.root
      .findAll((n) => (n.type as unknown) === "Text")
      .map((n) => [n.props.children].flat(Infinity).join(""));
    // The row's panel is up, its first choice (Watch) not taken.
    expect(texts).toContain("Watch");
    expect(onWatch).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });

  it("shows the blocks once read", async () => {
    const starter = openChannels(CTX, []).rows.find((r) =>
      r.id.startsWith("starter:"),
    )!;
    const tree = await open(jest.fn(), jest.fn(), starter.id);
    await act(async () => undefined);
    const texts = tree.root
      .findAll((n) => (n.type as unknown) === "Text")
      .map((n) => [n.props.children].flat(Infinity).join(""));
    expect(texts).toContain("WHAT IT PLAYS");
    expect(texts).toContain("HOW IT RUNS");
    expect(texts).toContain("Matching code");
    act(() => tree.unmount());
  });

  it("scrolls the blocks on Up and Down past the actions, within what there is", async () => {
    const scrollTo = jest
      .spyOn(ScrollView.prototype, "scrollTo")
      .mockImplementation(() => undefined);
    const tree = await open(jest.fn(), jest.fn());
    const view = tree.root.findByType(ScrollView);
    act(() => {
      view.props.onLayout({ nativeEvent: { layout: { height: 100 } } });
      view.props.onContentSizeChange(0, 130);
    });
    send("up");
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 0, animated: true });
    for (let i = 0; i < 9; i++) send("down");
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 30, animated: true });
    act(() => tree.unmount());
    scrollTo.mockRestore();
  });

  it.each([
    ["{}", false],
    ['{"kind":"custom"}', true],
    ["not json", false],
  ])(
    "says %s cannot be read, not that it is the leftovers",
    async (rawJson, newer) => {
      const id = openChannels(CTX, []).rows[0].id;
      const lineup = {
        ...CTX.lineup,
        channels: CTX.lineup.channels.map((c) =>
          c.id.value === id
            ? { ...c, source: { kind: "unusable" as const, rawJson } }
            : c,
        ),
      };
      const screen = openChannels({ ...CTX, lineup }, [], false, id);
      let tree!: ReturnType<typeof create>;
      await act(async () => {
        tree = create(
          withTheme(
            <ChannelPropertiesSheet
              screen={screen}
              notes={[]}
              s={(px) => px}
              choiceBox={(_, line) => line}
              day={undefined}
              describe={undefined}
              scroll={{ current: null }}
            />,
            null,
          ),
        );
      });
      const texts = tree.root
        .findAll((n) => (n.type as unknown) === "Text")
        .map((n) => [n.props.children].flat(Infinity).join(""));
      expect(texts).toContain("Can't be read");
      expect(texts.join().includes("Made by a newer version")).toBe(newer);
      expect(texts.join()).not.toContain("Plays what has no channel");
      act(() => tree.unmount());
    },
  );

  it("is handed the library that names its sources", async () => {
    const library = {} as never;
    let tree!: ReturnType<typeof create>;
    await act(async () => {
      tree = create(
        withFit(
          <ChannelsScreen
            ctx={CTX}
            choices={[]}
            about={openChannels(CTX, []).rows[0].id}
            library={library}
            onSave={jest.fn()}
            onReset={jest.fn()}
            onHousehold={jest.fn()}
            onWatch={jest.fn()}
            onClose={jest.fn()}
          />,
          null,
        ),
      );
    });
    expect(tree.root.findByType(ChannelPropertiesSheet).props.library).toBe(
      library,
    );
    act(() => tree.unmount());
  });

  it("is handed the days and names for What it holds", async () => {
    const id = RUN.days.find((d) => d.hidden === null && d.pool.length > 0)!
      .channel.id.value;
    const tree = await open(jest.fn(), jest.fn(), id, null, true);
    await act(async () => undefined);
    const texts = tree.root
      .findAll((n) => (n.type as unknown) === "Text")
      .map((n) => [n.props.children].flat(Infinity).join(""));
    expect(texts).toContain("WHAT IT HOLDS");
    expect(texts.join()).toContain("A synthetic title");
    act(() => tree.unmount());
  });

  it("holds back a day planned from what the channel played before, until the replan's arrives", async () => {
    const day = RUN.days.find((d) => d.hidden === null && d.pool.length > 0)!;
    const id = day.channel.id.value;
    // The day still says what played before the save: another source than the lineup's.
    const stale = {
      ...day,
      channel: {
        ...day.channel,
        source: { kind: "unusable" as const, rawJson: "{}" },
      },
    };
    let held: typeof day = stale as unknown as typeof day;
    const sheet = (ctx: typeof CTX) =>
      withFit(
        <ChannelsScreen
          ctx={ctx}
          choices={[]}
          about={id}
          days={() => [held]}
          describe={RUN.describe}
          onSave={jest.fn()}
          onReset={jest.fn()}
          onHousehold={jest.fn()}
          onWatch={jest.fn()}
          onClose={jest.fn()}
        />,
        null,
      );
    let tree!: ReturnType<typeof create>;
    await act(async () => {
      tree = create(sheet(CTX));
    });
    const texts = () =>
      tree.root
        .findAll((n) => (n.type as unknown) === "Text")
        .map((n) => [n.props.children].flat(Infinity).join(""));
    expect(texts()).toContain("WHAT IT PLAYS");
    expect(texts()).not.toContain("WHAT IT HOLDS");
    held = day;
    await act(async () => tree.update(sheet({ ...CTX })));
    expect(texts()).toContain("WHAT IT HOLDS");
    act(() => tree.unmount());
  });

  it("tells no holdings of a channel that is off", async () => {
    const off = openChannels(CTX, []).rows.find((r) => r.group !== "on")!.id;
    const day = RUN.days.find((d) => d.hidden === null && d.pool.length > 0)!;
    // Handed a day under its own ID, as one built before it was switched off.
    const days = () => [
      { ...day, channel: { ...day.channel, id: channelId(off) } },
    ];
    const tree = await open(jest.fn(), jest.fn(), off, null, true, days);
    await act(async () => undefined);
    const texts = tree.root
      .findAll((n) => (n.type as unknown) === "Text")
      .map((n) => [n.props.children].flat(Infinity).join(""));
    expect(texts).toContain("WHAT IT PLAYS");
    expect(texts).not.toContain("WHAT IT HOLDS");
    act(() => tree.unmount());
  });
});
