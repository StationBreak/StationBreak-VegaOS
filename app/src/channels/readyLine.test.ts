// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { LineupResult } from "../data/lineupSource";
import * as channelsModel from "./channelsModel";
import { readyLine } from "./readyLine";

const RUN = { lineup: {}, days: [], boundaryMs: 0n } as unknown as LineupResult;
const row = (
  id: string,
  number: number,
  over: Partial<channelsModel.ChannelRow> = {},
) =>
  ({
    id,
    number,
    name: `Name ${id}`,
    group: "on",
    reason: null,
    ...over,
  }) as channelsModel.ChannelRow;

describe("readyLine (Fire `ChannelReadyNotice`)", () => {
  afterEach(() => jest.restoreAllMocks());

  const rows = (...list: channelsModel.ChannelRow[]) =>
    jest.spyOn(channelsModel, "rowsOf").mockReturnValue(list);

  it("names one, counts more", () => {
    rows(row("a", 352), row("b", 400));
    expect(readyLine(RUN, new Set(["a"]))).toBe("352 Name a is on the air");
    expect(readyLine(RUN, new Set(["a", "b"]))).toBe(
      "2 channels are on the air",
    );
  });

  it("says nothing of one not switched on, off again, or with nothing to air", () => {
    rows(
      row("a", 1, { group: "off" }),
      row("b", 2, { reason: "EmptyToday" }),
      row("c", 3),
    );
    expect(readyLine(RUN, new Set(["a", "b"]))).toBeNull();
    expect(readyLine(RUN, new Set())).toBeNull();
  });
});
