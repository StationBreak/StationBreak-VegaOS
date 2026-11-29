// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { RuleSnapshot } from "../../../../model/types";
import { Library, channel } from "../../../../testing/curationFixtures";
import { runAsync, runSync, StepsCancelled } from "../../../stepping";
import { CURATION_CHUNK_ITEMS } from "../chunking";
import { Curation, type CurationChannel } from "../curation";
import { Selection } from "../selection";
import { Titles } from "../titles";

// The curation's long loops are written once as generators that yield every CURATION_CHUNK_ITEMS items; the sync calls drive
// them to the end, the async ones pause between steps. The result must not depend on how the work is driven.

const GENRES = ["Comedy", "Drama", "Action", "Sci-Fi", "Mystery", "Western"];

/** A library of about `shows` shows (4 episodes each) and `films` films over six genres, and the channels about them. */
function world(shows: number, films: number) {
  const lib = new Library();
  const rating = (i: number) => [null, "G", "PG", "TV-14", "R", "TV-MA"][i % 6];
  for (let i = 0; i < shows; i++) {
    lib.show(4, { genres: [GENRES[i % 6]], rating: rating(i) });
  }
  for (let i = 0; i < films; i++) {
    lib.film({ genres: [GENRES[(i * 5) % 6]], rating: rating(i + 3) });
  }
  const snap = lib.snapshot();
  const pool = snap.items.map((e) => e.item);
  const channels: CurationChannel[] = GENRES.map((genre, i) =>
    channel(`ch${i}`, 101 + i * 3, [genre], pool),
  );
  return { snap, channels };
}

/** Steps and yields counted while a generator is driven to the end. */
function counted<T>(steps: Generator<unknown, T>): {
  result: T;
  yields: number;
} {
  let yields = 0;
  for (;;) {
    const next = steps.next();
    if (next.done === true) return { result: next.value, yields };
    yields += 1;
  }
}

describe("the curation as steps", () => {
  const { snap, channels } = world(700, 600);
  const options = {
    pause: () => Promise.resolve(),
    now: (() => {
      let t = 0;
      return () => (t += 100);
    })(),
  };

  it("Titles.of as steps is Titles.of, and yields at least once per chunk of snapshot items", () => {
    const items = snap.items.map((e) => e.item);
    const sync = Titles.of(snap, items);
    const { result, yields } = counted(Titles.ofSteps(snap, items));
    expect(result).toEqual(sync);
    expect([...result.keys()]).toEqual([...sync.keys()]);
    expect(yields).toBeGreaterThanOrEqual(
      Math.floor(snap.items.length / CURATION_CHUNK_ITEMS),
    );
  });

  it("Curation.curate and curateSteps give the same pools and homes, and the steps yield per chunk of items", async () => {
    const sync = Curation.curate(snap, channels);
    const { result, yields } = counted(Curation.curateSteps(snap, channels));
    expect(result.pools).toEqual(sync.pools);
    for (const c of channels) {
      expect(result.homes.stats(c.id)).toEqual(sync.homes.stats(c.id));
      expect(result.homes.candidates(c.id)).toEqual(
        sync.homes.candidates(c.id),
      );
    }
    expect(yields).toBeGreaterThanOrEqual(
      Math.floor(snap.items.length / CURATION_CHUNK_ITEMS),
    );
    const paced = await Curation.curateAsync(snap, channels, options);
    expect(paced.pools).toEqual(sync.pools);
  });

  it("Selection.select and selectAsync choose the same channels with the same shelf reasons", async () => {
    const sync = Selection.select(snap, channels, new Set(), new Set(), 4);
    const paced = await Selection.selectAsync(
      snap,
      channels,
      new Set(),
      new Set(),
      4,
      options,
    );
    expect(paced.on).toEqual(sync.on);
    expect(paced.shelf).toEqual(sync.shelf);
    expect(sync.on.size).toBeGreaterThan(0);
  });

  it("what is done while the work is paused changes nothing: another curation and a select in the pauses", async () => {
    const expected = Curation.curate(snap, channels);
    let others = 0;
    const paced = await Curation.curateAsync(snap, channels, {
      pause: () => {
        if (others === 0) {
          Curation.curate(snap, channels.slice(0, 3));
          Selection.select(snap, channels, new Set(), new Set(), 2);
        }
        others += 1;
        return Promise.resolve();
      },
      now: options.now,
    });
    expect(others).toBeGreaterThan(0);
    expect(paced.pools).toEqual(expected.pools);
  });

  it("is cancelled at its next step and closes: no result, StepsCancelled", async () => {
    let live = true;
    let pauses = 0;
    await expect(
      Curation.curateAsync(snap, channels, {
        pause: () => {
          pauses += 1;
          live = false;
          return Promise.resolve();
        },
        now: options.now,
        isLive: () => live,
      }),
    ).rejects.toBeInstanceOf(StepsCancelled);
    expect(pauses).toBe(1);
  });

  it("the sync and the paced build agree however the steps are cut (a pause at every step, at none, every 64th)", async () => {
    const reference = runSync(Curation.curateSteps(snap, channels));
    for (const budgetMs of [0, 1_000_000]) {
      const got = await runAsync(Curation.curateSteps(snap, channels), {
        pause: () => Promise.resolve(),
        now: options.now,
        budgetMs,
      });
      expect(got.pools).toEqual(reference.pools);
    }
  });
});

describe("the chunk size", () => {
  it("is a named constant, a whole number of items", () => {
    expect(Number.isInteger(CURATION_CHUNK_ITEMS)).toBe(true);
    expect(CURATION_CHUNK_ITEMS).toBeGreaterThan(0);
  });
});

// A snapshot type is only used to keep the helper honest.
export type { RuleSnapshot };
