// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { RuleSnapshot } from "../model/types";
import type { CurationChannel } from "../engine/lineup/curation/curation";
import { Library, channel } from "./curationFixtures";

const GENRES = ["Comedy", "Drama", "Action", "Sci-Fi", "Mystery", "Western"];

/**
 * A synthetic world for the curation tests: `shows` shows (4 episodes each) and `films` films over six genres with a
 * realistic mix of ratings (unrated, G, PG, TV-14, R, TV-MA), and one channel per genre over the whole pool, PLUS a second
 * Comedy channel with the same pool (equal scores: the tie goes to the lower number) and a Drama channel whose pool lists
 * its first 50 items twice (duplicate items). Deterministic: the same world every call.
 */
export function curationWorld(
  shows: number,
  films: number,
): { snap: RuleSnapshot; channels: CurationChannel[] } {
  const lib = new Library();
  const rating = (i: number) => [null, "G", "PG", "TV-14", "R", "TV-MA"][i % 6];
  for (let i = 0; i < shows; i++) {
    lib.show(4, {
      genres: [GENRES[i % 6]],
      rating: rating(i),
      name: i % 7 === 0 ? `Show ${i}` : null,
    });
  }
  for (let i = 0; i < films; i++) {
    lib.film({
      genres: [GENRES[(i * 5) % 6]],
      rating: rating(i + 3),
      name: i % 5 === 0 ? `Film ${i}` : null,
    });
  }
  const snap = lib.snapshot();
  const pool = snap.items.map((e) => e.item);
  const channels: CurationChannel[] = GENRES.map((genre, i) =>
    channel(`ch${i}`, 101 + i * 3, [genre], pool),
  );
  channels.push(channel("tie", 102, ["Comedy"], pool));
  channels.push(
    channel("dup", 140, ["Drama"], [...pool.slice(0, 50), ...pool]),
  );
  return { snap, channels };
}
