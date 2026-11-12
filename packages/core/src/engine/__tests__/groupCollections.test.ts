// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  canonicalId,
  type CanonicalId,
  type RuleItem,
  type RuleSnapshot,
} from "../../model/types";
import type { ChannelRules } from "../../rules/types";
import {
  LIB,
  Src,
  collection,
  episode,
  idOf,
  movie,
  orderingOf,
  rules,
  snapshot,
} from "../../testing/snapshots";
import { groupCollectionsOf } from "../groupCollections";

// Ported from GroupCollectionsTest.kt.

const small = canonicalId("0".repeat(31) + "1");
const large = canonicalId("f".repeat(32));
const film1 = movie(idOf(1));
const film2 = movie(idOf(2));
const box = "Box Set 1 Collection";

function rotation(named: readonly CanonicalId[]): ChannelRules {
  return rules(
    named.map((id) => Src.collection(id)),
    { formatVersion: 2, ordering: orderingOf("rotation") },
  );
}

function mapOf(
  rulesOf: ChannelRules,
  snap: RuleSnapshot,
  ...pool: RuleItem[]
): Map<CanonicalId, CanonicalId | null> {
  const items = pool.map((it) => it.item);
  const films = groupCollectionsOf(rulesOf, snap, items);
  return new Map(items.map((it) => [it.id, films.get(it.id)]));
}

const curated = orderingOf("curated");

function curatedRules(named: readonly CanonicalId[] = []): ChannelRules {
  return rules([Src.library(LIB), ...named.map((id) => Src.collection(id))], {
    formatVersion: 3,
    ordering: curated,
  });
}

function named(name: string): RuleSnapshot {
  return snapshot({
    items: [film1],
    collections: [collection(small, { name, movies: [film1.item.id] })],
  });
}

describe("GroupCollections", () => {
  it("aFilmInTwoNamedCollectionsTakesTheSmallerIdFromTheTwoIdsGiven", () => {
    const snap = snapshot({
      items: [film1],
      collections: [
        collection(large, { movies: [film1.item.id] }),
        collection(small, { movies: [film1.item.id] }),
      ],
    });

    expect(
      mapOf(rotation([large, small]), snap, film1).get(film1.item.id),
    ).toBe(small);
    expect(
      mapOf(rotation([small, large]), snap, film1).get(film1.item.id),
    ).toBe(small);
  });

  it("onlyNamedCollectionsGroupFilms", () => {
    const unnamed = idOf(0x31);
    const snap = snapshot({
      items: [film1, film2],
      collections: [
        collection(large, { movies: [film1.item.id] }),
        collection(unnamed, { movies: [film1.item.id, film2.item.id] }),
      ],
    });

    const map = mapOf(rotation([large]), snap, film1, film2);

    expect(map.get(film1.item.id)).toBe(large);
    expect(map.get(film2.item.id)).toBeNull();
  });

  it("aCollectionOfShowsMapsNoFilms", () => {
    const ep = episode(idOf(3), idOf(0x10));
    const snap = snapshot({
      items: [film1, ep],
      collections: [
        collection(small, { series: [idOf(0x10)], episodes: [ep.item.id] }),
      ],
    });

    const map = mapOf(rotation([small]), snap, film1, ep);

    expect(map.get(film1.item.id)).toBeNull();
    expect(map.get(ep.item.id)).toBeNull();
  });

  it("anUnresolvedCollectionIsSkipped", () => {
    const members = [film1.item.id];
    const snap = snapshot({
      items: [film1],
      collections: [collection(large, { movies: members })],
    });
    const names = rotation([small]);

    expect(mapOf(names, snap, film1).get(film1.item.id)).toBeNull();
  });

  it("filmsOutsideThePoolAreNotInTheMap", () => {
    const snap = snapshot({
      items: [film1, film2],
      collections: [
        collection(small, { movies: [film1.item.id, film2.item.id] }),
      ],
    });

    const films = groupCollectionsOf(rotation([small]), snap, [film1.item]);

    expect(films.get(film1.item.id)).toBe(small);
    expect(films.get(film2.item.id)).toBeNull();
  });

  it("aModeWithoutCapsHasAnEmptyMap", () => {
    const members = [film1.item.id];
    const snap = snapshot({
      items: [film1],
      collections: [collection(small, { movies: members })],
    });
    const chronological = rules([Src.collection(small)], {
      ordering: orderingOf("chronological"),
    });

    expect(
      groupCollectionsOf(chronological, snap, [film1.item]).get(film1.item.id),
    ).toBeNull();
  });

  it("curatedMapsEveryCollectionNotOnlyNamedOnes", () => {
    const ep = episode(idOf(3), idOf(0x10));
    const snap = snapshot({
      items: [film1, film2, ep],
      collections: [
        collection(large, { name: box, movies: [film1.item.id] }),
        collection(small, {
          name: box,
          movies: [film2.item.id],
          episodes: [ep.item.id],
        }),
      ],
    });

    const map = mapOf(curatedRules(), snap, film1, film2, ep);

    expect(map.get(film1.item.id)).toBe(large);
    expect(map.get(film2.item.id)).toBe(small);
    expect(map.get(ep.item.id)).toBeNull();
  });

  it("curatedTakesTheSmallestCollectionId", () => {
    const snap = snapshot({
      items: [film1],
      collections: [
        collection(large, { name: box, movies: [film1.item.id] }),
        collection(small, { name: box, movies: [film1.item.id] }),
      ],
    });

    // Named or not, the smallest ID of every snapshot collection wins.
    expect(mapOf(curatedRules([large]), snap, film1).get(film1.item.id)).toBe(
      small,
    );
    expect(mapOf(curatedRules(), snap, film1).get(film1.item.id)).toBe(small);
  });

  it("curatedMapsOnlyFilmsOfThePool", () => {
    const snap = snapshot({
      items: [film1, film2],
      collections: [
        collection(small, {
          name: box,
          movies: [film1.item.id, film2.item.id],
        }),
      ],
    });

    const films = groupCollectionsOf(curatedRules(), snap, [film1.item]);

    expect(films.get(film1.item.id)).toBe(small);
    expect(films.get(film2.item.id)).toBeNull();
  });

  it("otherModesAreUnchanged", () => {
    const snap = snapshot({
      items: [film1, film2],
      collections: [
        collection(large, { movies: [film1.item.id] }),
        collection(small, { movies: [film2.item.id] }),
      ],
    });

    // Rotation maps the named collections only; a mode without caps maps nothing.
    const rotationMap = mapOf(rotation([large]), snap, film1, film2);
    expect(rotationMap.get(film1.item.id)).toBe(large);
    expect(rotationMap.get(film2.item.id)).toBeNull();
    const shuffle = rules([Src.collection(small)], {
      ordering: orderingOf("shuffle"),
    });
    expect(mapOf(shuffle, snap, film1, film2).get(film2.item.id)).toBeNull();
  });

  it("curatedGroupsOnlyCollectionsNamedCollection", () => {
    const snap = snapshot({
      items: [film1, film2],
      collections: [
        collection(small, {
          name: "Box Set 1",
          movies: [film1.item.id, film2.item.id],
        }),
        collection(large, { name: null, movies: [film1.item.id] }),
      ],
    });

    expect(
      mapOf(curatedRules(), snap, film1, film2).get(film1.item.id),
    ).toBeNull();
    expect(
      mapOf(curatedRules(), snap, film1, film2).get(film2.item.id),
    ).toBeNull();
  });

  it("theNameEndsInCollectionAfterAsciiFoldAndTrim", () => {
    for (const name of [
      "box set 1 COLLECTION",
      "  Box Set 1 Collection  ",
      "A Collection",
    ]) {
      expect([
        name,
        mapOf(curatedRules(), named(name), film1).get(film1.item.id),
      ]).toEqual([name, small]);
    }
    const notBoxSets = [
      "Collection",
      "Box Set Collections",
      "Box Set Collection 2",
      "Box Set Collection",
    ];
    for (const name of [...notBoxSets, ""]) {
      expect([
        name,
        mapOf(curatedRules(), named(name), film1).get(film1.item.id),
      ]).toEqual([name, null]);
    }
  });

  it("anUnnamedCollectionDoesNotHideALargerNamedOne", () => {
    const snap = snapshot({
      items: [film1],
      collections: [
        collection(small, { name: "Mixed Bag", movies: [film1.item.id] }),
        collection(large, { name: box, movies: [film1.item.id] }),
      ],
    });

    expect(mapOf(curatedRules(), snap, film1).get(film1.item.id)).toBe(large);
  });
});
