// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { act, create } from "react-test-renderer";
import { withTheme } from "../layout/testing";
import { runEngine } from "../runEngine";
import { ChannelPropertiesSheet, statusLine } from "./ChannelPropertiesSheet";
import { channelsKey, openChannels, type ChannelRow } from "./channelsModel";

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
    expect(statusLine(row({}), since)).toBe(
      "On since Dec 22, 2026  ·  in today's guide",
    );
    expect(statusLine(row({ reason: "AllExcluded" }), since)).toBe(
      "On since Dec 22, 2026  ·  not in today's guide: Everything that fits is excluded",
    );
  });

  it("says why a channel is not on, or off", () => {
    expect(
      statusLine(row({ group: "shelf", shelfReason: "optIn" }), since),
    ).toBe("Not switched on  ·  Only on if you switch it on");
    expect(statusLine(row({ group: "off" }), since)).toBe(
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
    expect(texts).not.toContain("About this channel");
    expect(texts).toContain("BACK  Return to Channels");
    act(() => tree.unmount());
  });
});
