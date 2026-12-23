import { channelId } from "../../../model/channelId";
import {
  createLineupChannel,
  isViewerMade,
  starterSource,
  unusableSource,
  type ChannelSource,
} from "../lineup";
import { rules, sourceGenre } from "../../../testing/curationFixtures";

// Fire `isTheViewers` (LineupService.kt): what a reset and a fresh choice keep.
describe("isViewerMade", () => {
  const of = (id: string, source: ChannelSource) =>
    isViewerMade(
      createLineupChannel({
        id: channelId(id),
        defaultNumber: 500,
        numberOverride: null,
        nameOverride: null,
        state: "on",
        source,
        onSinceMs: 5n,
      }),
    );

  it("counts a retired starter this app cannot read when its stored kind says custom", () => {
    expect(
      of("starter:gone", unusableSource('{"kind":"custom","rules":"x"}')),
    ).toBe(true);
  });

  it("does not count other unreadable sources or a starter", () => {
    for (const raw of ['{"kind":"starter"}', "null", "not json"]) {
      expect(of("starter:gone", unusableSource(raw))).toBe(false);
    }
    expect(
      of(
        "starter:western",
        starterSource({
          recipeKey: "western",
          edited: false,
          rules: rules([sourceGenre("drama")]),
        }),
      ),
    ).toBe(false);
    expect(of("custom:a", unusableSource("null"))).toBe(true);
  });
});
