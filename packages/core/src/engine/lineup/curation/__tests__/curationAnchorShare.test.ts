// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  Library,
  channel,
  collection,
  idOf,
  sourceCollection,
} from "../../../../testing/curationFixtures";
import { scheduleItemGroupId } from "../../../../model/types";
import { Curation, type CurationChannel } from "../curation";
import type { CanonicalId } from "../../../../model/types";
import { HOUR } from "../../../../testing/curationFixtures";

// Ported from CurationAnchorShareTest.kt (#1153): one episode in a small collection must not make a channel the whole series' home.

function smallAnchor(episodesInCollection: number) {
  const lib = new Library();
  const series = lib.show(20, { genres: ["Comedy"] });
  const episodes = lib.itemsOf([series]);
  const own = lib.film({ ms: 6n * HOUR, genres: ["Romance"] });
  const box = idOf(0x0f00);
  const big = channel("ch-big", 102, ["Comedy"], episodes);
  const inBox = episodes.slice(0, episodesInCollection);
  lib.collections.push(collection(box, [], new Set(inBox.map((e) => e.id))));
  const pool = [...inBox, ...lib.itemsOf([own])];
  const small = channel("ch-small", 162, ["Romance"], pool, {
    anchors: [sourceCollection(box)],
  });
  return { lib, series, own, big, small };
}

describe("an anchor homes a title only where the channel can air a quarter of it (#1153)", () => {
  it("anAnchorThatCannotAirAQuarterOfATitleIsOnlyAGuest", () => {
    for (const count of [1, 2]) {
      const x = smallAnchor(count);
      const snap = x.lib.snapshot();
      const homes = Curation.homes(snap, [x.small, x.big]);
      expect({ count, home: homes.homeOf(x.series) }).toEqual({
        count,
        home: x.big.id,
      });
      expect(homes.homeOf(x.own)).toEqual(x.small.id);
      // Still a guest on the anchored channel, with its own episodes airing there.
      const pools = Curation.pools(snap, [x.small, x.big]);
      const guestEpisodes = (pools.get(x.small.id)?.items ?? []).filter(
        (i) => scheduleItemGroupId(i) === x.series,
      );
      expect(guestEpisodes.length).toBe(count);
      expect(
        (pools.get(x.big.id)?.items ?? []).filter(
          (i) => scheduleItemGroupId(i) === x.series,
        ).length,
      ).toBe(20);
    }
  });

  it("anAnchorThatAirsAQuarterOfATitleStillWinsTheHome", () => {
    const x = smallAnchor(5);
    expect(
      Curation.homes(x.lib.snapshot(), [x.small, x.big]).homeOf(x.series),
    ).toEqual(x.small.id);
  });

  it("the quarter is exact: 5 of 20 episodes wins, 4 of 20 does not", () => {
    const four = smallAnchor(4);
    expect(
      Curation.homes(four.lib.snapshot(), [four.small, four.big]).homeOf(
        four.series,
      ),
    ).toEqual(four.big.id);
  });

  it("withNoChannelAbleToAirAQuarterTheAnchorsStillHome", () => {
    const lib = new Library();
    const s = lib.show(5, { genres: ["Comedy"] });
    const eps = lib.itemsOf([s]);
    const channels: CurationChannel[] = eps.map((ep, i) => {
      const box = idOf(0x0f01 + i);
      lib.collections.push(collection(box, [], new Set([ep.id])));
      return channel(`ch-${i}`, 100 + i, ["Comedy"], [ep], {
        anchors: [sourceCollection(box)],
      });
    });
    const home: CanonicalId | null = null as CanonicalId | null;
    void home;
    expect(Curation.homes(lib.snapshot(), channels).homeOf(s)).toEqual(
      channels[0].id,
    );
  });
});
