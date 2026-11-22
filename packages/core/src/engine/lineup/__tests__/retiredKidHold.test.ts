// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { channelId } from "../../../model/channelId";
import { SERVER, USER } from "../../../testing/catalogFixtures";
import { planOf } from "../../../testing/plannerFixtures";
import { Src, idOf, movie, rules, snapshot } from "../../../testing/snapshots";
import { evaluatePool } from "../../poolEvaluator";
import { POOL_CUSTOM, POOL_KIDS_ONLY } from "../../poolPolicy";
import {
  createLineup,
  createLineupChannel,
  customSource,
  LineupIds,
  starterSource,
  type LineupChannel,
} from "../lineup";
import { basePolicyOf, isKidChannel } from "../kidStatus";
import { StarterCatalog } from "../starterCatalog";

// Ported from RetiredKidHoldTest.kt (#1044, reference #1049): a retired kid recipe's channel becomes Custom on migration
// but stays kids-only by its ID's key.

const kid = idOf(0x9001);
const noEvidence = idOf(0x9002);
const unrated = idOf(0x9003);
const familyPg = idOf(0x9004);
const library = snapshot({
  items: [
    movie(kid, { rating: "G", genres: ["Animation", "Family"] }),
    movie(noEvidence, { rating: "G", genres: ["Animation"] }),
    movie(unrated, { genres: ["Animation", "Family"] }),
    movie(familyPg, { rating: "PG", genres: ["Animation", "Family"] }),
  ],
});

function stored(key: string, number: number): LineupChannel {
  return createLineupChannel({
    id: LineupIds.starter(key),
    defaultNumber: number,
    numberOverride: null,
    nameOverride: null,
    state: "on",
    source: starterSource({
      recipeKey: key,
      edited: false,
      rules: rules([Src.genre("Animation")], { maxRating: "PG" }),
    }),
    onSinceMs: 5n,
  });
}

function migrated(channel: LineupChannel): LineupChannel {
  const old = createLineup({
    serverId: SERVER,
    userId: USER,
    catalogVersion: StarterCatalog.VERSION - 1,
    utcOffsetMinutes: 0,
    finalised: true,
    channels: [channel],
  });
  const next = planOf(old, library, StarterCatalog);
  return next.channels.find(
    (c) => c.id.value === channel.id.value,
  ) as LineupChannel;
}

function idsOf(c: LineupChannel, policy: typeof POOL_CUSTOM) {
  if (c.source.kind !== "custom") throw new Error("not custom");
  return new Set(
    evaluatePool(c.source.rules, library, policy).items.map((it) => it.id),
  );
}

describe("a retired kid recipe's hold", () => {
  it("aMigratedRetiredKidChannelIsKidsOnlyAtEveryOldNumber", () => {
    const cases = [
      ["lights-out", 44],
      ["lights-out", 20],
      ["lights-out", 150],
      ["tall-tales-club", 72],
    ] as const;
    for (const [key, number] of cases) {
      const label = `${key} at ${number}`;
      const now = migrated(stored(key, number));
      expect({ label, source: now.source.kind }).toEqual({
        label,
        source: "custom",
      });
      expect({ label, kid: isKidChannel(now) }).toEqual({ label, kid: true });
      const policy = basePolicyOf(now);
      expect({ label, policy }).toEqual({ label, policy: POOL_KIDS_ONLY });
      expect({ label, kept: idsOf(now, policy) }).toEqual({
        label,
        kept: new Set([kid]),
      });
      // The hold is what excludes them: an open custom channel would air more.
      const open = idsOf(now, POOL_CUSTOM);
      expect(open.has(noEvidence) || open.has(familyPg)).toBe(true);
    }
  });

  it("aKidKeyedLeftoversIdIsKidByKeyWhenCustom", () => {
    const kidOdds = createLineupChannel({
      id: LineupIds.leftovers("kids-odds-and-ends"),
      defaultNumber: 150,
      numberOverride: null,
      nameOverride: null,
      state: "on",
      source: customSource(rules([Src.genre("Animation")])),
      onSinceMs: 5n,
    });
    expect(isKidChannel(kidOdds)).toBe(true);
    expect(basePolicyOf(kidOdds)).toEqual(POOL_KIDS_ONLY);
  });

  it("aCustomChannelWithANonKidKeyStaysCustom", () => {
    const ids = [
      LineupIds.starter("alpha"),
      LineupIds.leftovers("odds-and-ends"),
      channelId("custom:x"),
    ];
    for (const id of ids) {
      const channel = createLineupChannel({
        id,
        defaultNumber: 150,
        numberOverride: null,
        nameOverride: null,
        state: "on",
        source: customSource(rules([Src.genre("Animation")])),
        onSinceMs: 5n,
      });
      expect({ id: id.value, kid: isKidChannel(channel) }).toEqual({
        id: id.value,
        kid: false,
      });
      expect(basePolicyOf(channel)).toEqual(POOL_CUSTOM);
    }
  });
});
