import React from "react";
import { Text } from "react-native";
import { act, create } from "react-test-renderer";
import { DAY_START, MIN, dayOf } from "../live/liveFixtures";
import { Guide } from "./Guide";

// The programme the picture is holding, over the day as laid out anew (Fire GuidePlayingAiringTest). Synthetic days.

jest.mock("@amazon-devices/react-native-kepler", () => ({
  useTVEventHandler: () => undefined,
}));

const base = dayOf(1, [[0, 360, "new", 0]]);
const DAYS = [
  {
    ...base,
    channel: {
      ...base.channel,
      source: { kind: "custom", rules: { maxRating: null } },
    },
  },
] as unknown as React.ComponentProps<typeof Guide>["days"];

const HELD = {
  channelId: DAYS[0].channel.id.value,
  itemId: "kept",
  blockStartMs: DAY_START,
  blockEndMs: DAY_START + 20 * MIN,
};

// One function for every render, as the app's: a new one would rebuild the grid by itself.
const describeItem = (id: string) => ({
  title: id === "kept" ? "Kept Film" : "New Film",
  seriesName: null,
  kind: "Movie" as const,
  seasonNumber: null,
  episodeNumber: null,
  productionYear: null,
  runtimeMs: null,
});

const guide = (nowMs: number) => (
  <Guide
    days={DAYS}
    nowMs={nowMs}
    held={HELD}
    describe={describeItem}
    onTune={jest.fn()}
    onClose={jest.fn()}
    dayEndMs={DAY_START + 1440 * MIN}
  />
);

it("shows the held programme until it ends, then the schedule's own", () => {
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(guide(DAY_START + 10 * MIN));
  });
  const shows = (title: string) =>
    tree.root
      .findAllByType(Text)
      .some((t) => [t.props.children].flat().join("") === title);
  expect(shows("Kept Film")).toBe(true);
  // Still the same half hour, so only the held programme's end can rebuild the grid.
  act(() => tree.update(guide(DAY_START + 25 * MIN)));
  expect(shows("Kept Film")).toBe(false);
  expect(shows("New Film")).toBe(true);
});
