// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { channelId } from "../channelId";

describe("ChannelIdTest", () => {
  test("equalValuesAreTheSameChannel", () => {
    expect(channelId("ch-1")).toEqual(channelId("ch-1"));
    expect(channelId("ch-1")).not.toEqual(channelId("ch-2"));
  });

  test("keepsItsValue", () => {
    expect(channelId("ch-1").value).toBe("ch-1");
  });

  test("rejectsABlankValue", () => {
    expect(() => channelId("")).toThrow();
    expect(() => channelId("  ")).toThrow();
  });
});
