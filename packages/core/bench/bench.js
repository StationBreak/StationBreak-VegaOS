// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
// Pool, planner and channelDays timings over a synthetic library (#464). Not a test and not run by CI.
//
//   npm run build && node packages/core/bench/bench.js [items=5000] [series=70] [reps=3]
//   node --cpu-prof --cpu-prof-dir=/tmp/prof packages/core/bench/bench.js     (then read the .cpuprofile)
//
// Every rep reads a FRESH snapshot (new item objects), so the per-item caches start cold, as on a first run. The numbers are
// Node on this machine; the device (Hermes, armv7) is a fixed multiple slower (#464: one pass took over 8 s there).
"use strict";
const path = require("node:path");
const dist = path.join(__dirname, "..", "dist");
const load = (p) => require(path.join(dist, p));
const { syntheticSnapshot } = load("synthetic/syntheticSnapshot");
const { evaluatePool } = load("engine/poolEvaluator");
const { LineupPlanner } = load("engine/lineup/lineupPlanner");
const { channelDays, Ceilings, policyRules } = load(
  "engine/lineup/channelDays",
);
const { StarterCatalog } = load("engine/lineup/starterCatalog");
const { CollectionNames } = load("model/types");
const { SERVER, USER } = load("testing/catalogFixtures");
const { nextDayStart } = load("testing/plannerFixtures");
const { encodeLineup, decodeLineup } = load("engine/lineup/lineupCodec");
const { refreshMeta } = load("engine/lineup/refreshMeta");

const items = Number(process.argv[2] ?? 5000);
const seriesCount = Number(process.argv[3] ?? 70);
const reps = Number(process.argv[4] ?? 3);

// A deterministic generator (no Math.random): the same library every run.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const RATINGS = [
  "G",
  "PG",
  "PG-13",
  "R",
  "NC-17",
  "TV-Y",
  "TV-Y7",
  "TV-G",
  "TV-PG",
  "TV-14",
  "TV-MA",
  "NR",
  "Not Rated",
  "Approved",
  "",
  null,
  "DE-12",
  "GB-15",
];
const GENRES = [
  "Action",
  "Adventure",
  "Animation",
  "Comedy",
  "Crime",
  "Documentary",
  "Drama",
  "Family",
  "Fantasy",
  "History",
  "Horror",
  "Music",
  "Mystery",
  "Romance",
  "Science Fiction",
  "Thriller",
  "War",
  "Western",
  "Children",
  "Reality",
  "Sci-Fi & Fantasy",
  "Kids",
];
const TAGS = [
  "based on novel",
  "murder",
  "friendship",
  "superhero",
  "space",
  "teen",
  "coming of age",
  "heist",
  "gore",
  "mass murder",
  "sex",
  "nudity",
  "nude",
  "kids",
  "road trip",
  "dystopia",
  "time travel",
  "cult film",
  "anime",
  "christmas",
  "sports",
  "alien invasion",
  "slasher",
  "torture",
  "family",
  "magic",
  "high school",
  "world war ii",
  "cartoon",
  "stand-up",
  "biography",
  "found footage",
  "zombie",
  "serial killer",
  "revenge",
  "female nudity",
  "Black Comedy",
  "Neo–Noir",
  " spaced  out ",
  "x-rated",
];
const STUDIOS = [
  // A real library holds hundreds of studios, and a themed recipe is matched against every one (#462).
  ...Array.from({ length: 1500 }, (_, i) => `Studio Number ${i} Pictures Ltd.`),
  "Warner Bros.",
  "Universal Pictures",
  "Paramount",
  "Nickelodeon",
  "Disney Channel",
  "Pixar",
  "Netflix",
  "HBO",
  "A24",
  "BBC",
  "Cartoon Network",
  "Lionsgate",
];
const pick = (r, list) => list[Math.floor(r() * list.length)];
function some(r, list, max) {
  const n = Math.floor(r() * (max + 1));
  const out = [];
  for (let i = 0; i < n; i++) out.push(pick(r, list));
  return out;
}

// The synthetic library's items, re-shaped: episodes spread over `seriesCount` series, each with genres, tags, studios and a
// rating of its own, and movies likewise. Everything the engine reads from an item is filled with realistic variety.
function snapshot() {
  const base = syntheticSnapshot(items);
  const r = rng(464);
  const known = [];
  for (const entry of base.items) {
    const id = entry.item.seriesId;
    if (id !== null && known.length < seriesCount && !known.includes(id))
      known.push(id);
  }
  const series = new Map();
  for (const id of known) {
    series.set(id, {
      id,
      officialRating: pick(r, RATINGS),
      genres: some(r, GENRES, 3),
      tags: some(r, TAGS, 4),
      studios: some(r, STUDIOS, 2),
      name: "Series " + id.slice(-4),
      providerIds: new Map(),
    });
  }
  let e = 0;
  const out = base.items.map((entry) => {
    const episode = entry.item.kind === "Episode";
    const seriesId = episode ? known[e++ % known.length] : null;
    return {
      ...entry,
      item: { ...entry.item, seriesId },
      officialRating: pick(r, RATINGS),
      genres: some(r, GENRES, 3),
      tags: some(r, TAGS, 4),
      studios: some(r, STUDIOS, 2),
      name: "Title " + entry.item.id.slice(-6),
    };
  });
  return { ...base, items: out, series };
}

const time = (fn) => {
  const t = performance.now();
  const result = fn();
  return [performance.now() - t, result];
};
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const NOW = 1n;
const names = new CollectionNames(new Map());
const plan = (snap) =>
  LineupPlanner.plan(
    null,
    SERVER,
    USER,
    0,
    snap,
    names,
    NOW,
    nextDayStart(NOW),
    {},
  );

const sample = { pools: [], planMs: [], daysMs: [], passMs: [] };
let channels = 0;
let kept = 0;
for (let rep = 0; rep < reps; rep++) {
  let snap = snapshot();
  const [planMs, lineup] = time(() => plan(snap));
  sample.planMs.push(planMs);
  snap = snapshot();
  const ceilings = new Ceilings(StarterCatalog, lineup.catalogVersion);
  const starters = lineup.channels.filter((c) => c.source.kind === "starter");
  channels = starters.length;
  let total = 0;
  let worst = 0;
  for (const channel of starters) {
    const { rules, policy } = policyRules(
      ceilings,
      channel.source.rules,
      channel,
    );
    const [ms, pool] = time(() => evaluatePool(rules, snap, policy));
    total += ms;
    worst = Math.max(worst, ms);
    kept += pool.items.length;
  }
  sample.pools.push(total);
  sample.passMs.push(worst);
  snap = snapshot();
  const [daysMs] = time(() =>
    channelDays(lineup, NOW + 86_400_000n, () => snap, { extrasFromMs: null }),
  );
  sample.daysMs.push(daysMs);
}
const f = (xs) =>
  `${median(xs).toFixed(0)} ms (min ${Math.min(...xs).toFixed(0)}, max ${Math.max(...xs).toFixed(0)})`;
console.log(
  `library: ${items} items, ${seriesCount} series, ${reps} reps (medians; each rep on a fresh snapshot)`,
);
console.log(
  `evaluatePool, all ${channels} starter channels in turn: ${f(sample.pools)}`,
);
console.log(
  `evaluatePool, slowest single channel:           ${f(sample.passMs)}`,
);
console.log(
  `first plan (LineupPlanner.plan):                ${f(sample.planMs)}`,
);
console.log(
  `channelDays, one day:                           ${f(sample.daysMs)}`,
);
console.log(`(pool items kept across channels, a checksum: ${kept / reps})`);

// The longest single step (#462): what a paced run cannot cut short, so what a thread monitor sees. Every step of a paced
// run is timed by its observer, and the longest per label is shown, with the longest of all.
function longestSteps(label, run) {
  const worst = new Map();
  const observe = () => ({
    step(name, ms) {
      if (ms > (worst.get(name) ?? -1)) worst.set(name, ms);
    },
    end() {},
  });
  return run({
    pause: async () => {},
    now: () => performance.now(),
    budgetMs: 8,
    observe,
  }).then((result) => {
    const top = [...worst].sort((a, b) => b[1] - a[1]).slice(0, 4);
    console.log(
      `${label}: longest step ${top[0][1].toFixed(0)} ms; ` +
        top.map(([n, ms]) => `${n} ${ms.toFixed(0)}`).join(", "),
    );
    return result;
  });
}

(async () => {
  const snap = snapshot();
  const stored = plan(snap);
  const bytes = encodeLineup(stored, refreshMeta());
  const [decodeMs, back] = time(() => decodeLineup(bytes));
  console.log(
    `decodeLineup of a ${(bytes.length / 1024).toFixed(0)} KiB file (one call): ${decodeMs.toFixed(0)} ms`,
  );
  if (load("engine/lineup/lineupCodec").decodeLineupSteps !== undefined) {
    const { decodeLineupSteps } = load("engine/lineup/lineupCodec");
    await longestSteps("decodeLineupSteps", (opts) =>
      load("engine/stepping").runAsync(decodeLineupSteps(bytes), opts),
    );
  }
  // A refresh of the stored lineup, from a fresh snapshot (cold caches), as the device's background refresh does.
  await longestSteps("LineupPlanner.planAsync refresh", (opts) =>
    LineupPlanner.planAsync(
      back.lineup,
      SERVER,
      USER,
      0,
      { ...snapshot(), collectionsSynced: true },
      names,
      NOW + 1n,
      nextDayStart(NOW + 1n),
      opts,
      {},
    ),
  );
  await longestSteps("LineupPlanner.planAsync from nothing", (opts) =>
    LineupPlanner.planAsync(
      null,
      SERVER,
      USER,
      0,
      snapshot(),
      names,
      NOW,
      nextDayStart(NOW),
      opts,
      {},
    ),
  );
})();
