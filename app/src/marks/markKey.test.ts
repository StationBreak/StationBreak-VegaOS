import {
  customSource,
  leftoversSource,
  unusableSource,
  type LineupChannel,
} from "@stationbreak/core/src/engine/lineup/lineup";
import type { ChannelRules } from "@stationbreak/core/src/rules/types";
import { markKeyOfChannel } from "./markKey";

const channelWith = (source: unknown): LineupChannel =>
  ({ source }) as unknown as LineupChannel;

describe("markKeyOfChannel", () => {
  it("is the recipe key of a starter or leftovers channel", () => {
    expect(
      markKeyOfChannel(
        channelWith({ kind: "starter", recipeKey: "little-farm" }),
      ),
    ).toBe("little-farm");
    expect(
      markKeyOfChannel(
        channelWith(leftoversSource({ recipeKey: "odds", maxRating: null })),
      ),
    ).toBe("odds");
  });

  it("is null for a custom, an unreadable or a missing source", () => {
    expect(
      markKeyOfChannel(channelWith(customSource({} as ChannelRules))),
    ).toBeNull();
    expect(markKeyOfChannel(channelWith(unusableSource("{}")))).toBeNull();
    expect(markKeyOfChannel(channelWith(undefined))).toBeNull();
  });
});
