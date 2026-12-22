// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { act, create } from "react-test-renderer";
import { withTheme } from "../layout/testing";
import { runEngine } from "../runEngine";
import { ChannelPropertiesSheet, statusLine } from "./ChannelPropertiesSheet";
import { ChannelsScreen } from "./ChannelsScreen";
import { channelsKey, openChannels, type ChannelRow } from "./channelsModel";

const mockKeys: ((event: unknown) => void)[] = [];
jest.mock(
  "@amazon-devices/react-native-kepler",
  () => ({
    useTVEventHandler: (handler: (event: unknown) => void) => {
      mockKeys.push(handler);
    },
  }),
  { virtual: true },
);
jest.mock("@shopify/flash-list", () => ({ FlashList: () => null }));

// The channel properties sheet: who the channel is, its status and its actions. Synthetic data.

const RUN = runEngine({
  librarySize: 400,
  nowMs: BigInt(Date.UTC(2026, 10, 12, 20, 0, 0)),
  offsetMinutes: 0,
  clock: () => 0,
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
  reason: null,
  shelfReason: null,
  hasOverride: false,
  markKey: null,
  ...over,
});

describe("statusLine (Fire `Status`)", () => {
  const since = new Date(2026, 11, 22, 12).getTime();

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
    ).toBe("Not switched on  ·  Only on if you switch it on");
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
            planned={CTX.lineup}
            notes={["A synthetic refusal"]}
            s={(px) => px}
            choiceStyle={() => ({})}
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
    act(() => tree.unmount());
  });
});

describe("a channel switched on since the screen opened", () => {
  it("is getting ready, with nothing said of today's guide", async () => {
    const screen = openChannels(CTX, []);
    const id = screen.rows[0].id;
    const planned = {
      ...CTX.lineup,
      channels: CTX.lineup.channels.filter((c) => c.id.value !== id),
    };
    let tree!: ReturnType<typeof create>;
    await act(async () => {
      tree = create(
        withTheme(
          <ChannelPropertiesSheet
            screen={{ ...screen, about: id }}
            planned={planned}
            notes={[]}
            s={(px) => px}
            choiceStyle={() => ({})}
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
    act(() => tree.unmount());
  });
});
