// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { act, create } from "react-test-renderer";
import type { Lineup } from "@stationbreak/core";
import type { LineupResult } from "../data";
import { movedChannels, useMovedNote } from "./movedNote";

const DAY = 86_400_000n;
const channel = (value: string, name: string) => ({
  id: { idKind: "ChannelId", value },
  nameOverride: name,
  source: {},
});
const notice = (value: string, from: number, to: number, day = 100n) => ({
  id: { idKind: "ChannelId", value },
  from,
  to,
  day,
});

const LINEUP = {
  channels: [
    channel("a", "Beta"),
    channel("b", "Alpha"),
    channel("c", "Gamma"),
  ],
  movedNotices: [
    notice("c", 30, 200),
    notice("a", 48, 100),
    notice("b", 47, 100),
    notice("gone", 12, 101),
  ],
} as unknown as Lineup;

describe("movedChannels", () => {
  it("lists the channels still there by new number, then name", () => {
    expect(movedChannels(LINEUP, 100n * DAY)).toEqual([
      { name: "Alpha", from: 47, to: 100 },
      { name: "Beta", from: 48, to: 100 },
      { name: "Gamma", from: 30, to: 200 },
    ]);
  });

  it("drops a notice older than the days it is kept", () => {
    expect(movedChannels(LINEUP, 161n * DAY)).toEqual([]);
  });
});

describe("useMovedNote", () => {
  // What it shows with the guide open (`open`) and Family Mode on (`locked`).
  function read(run: LineupResult, open: boolean, locked: boolean) {
    let note!: ReturnType<typeof useMovedNote>;
    function Probe() {
      note = useMovedNote(run, open, locked);
      return null;
    }
    act(() => {
      create(React.createElement(Probe));
    });
    return note;
  }
  const runOf = (userId: string, edit?: LineupResult["edit"]) =>
    ({
      edit,
      lineup: { ...LINEUP, serverId: "server", userId },
    }) as unknown as LineupResult;

  beforeEach(() => jest.useFakeTimers({ now: Number(100n * DAY) }));
  afterEach(() => jest.useRealTimers());

  it("waits for the guide, and for Family Mode to be off", () => {
    const run = runOf("waits");
    expect(read(run, false, false).moved).toEqual([]);
    expect(read(run, true, true).moved).toEqual([]);
    expect(read(run, true, false).moved).toHaveLength(3);
  });

  it("asks again at the next opening when the save failed, not when it was saved", async () => {
    for (const [kind, rows] of [
      ["failed", 3],
      ["saved", 0],
    ] as const) {
      const run = runOf(kind, () => Promise.resolve({ kind } as never));
      const note = read(run, true, false);
      await act(async () => note.dismiss());
      expect(read(run, true, false).moved).toHaveLength(rows);
    }
  });
});
