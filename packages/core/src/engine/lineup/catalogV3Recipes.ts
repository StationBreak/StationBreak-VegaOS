// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { KIDS_GENRES } from "../kidHold";
import type { Season } from "./season";
import {
  NO_EXTRAS,
  checkFilters,
  checkSource,
  type FilterKind,
  type Filters,
  type Source,
} from "../../rules/types";
import {
  createRecipe,
  type Band,
  type QualifyingBar,
  type Recipe,
} from "./recipe";
import {
  containsMatcher,
  exactMatcher,
  prefixMatcher,
  wordMatcher,
  type Anchor,
  type FormatPromise,
  type NameMatcher,
} from "./theme";

// The catalog-3 recipes (spec 23): a themed, curated version of every starter channel, with the same key, number,
// band, ceiling and opt-in as catalog version 2. They are the live catalog's recipes (`StarterCatalog` version 3).
//
// Anchors and theme studios are rules sources, so a kid channel's anchors still pass its kid hold and its ceiling. A
// recipe's anchors are ordered most important first, because the resolver keeps the leading ones that fit the
// per-starter byte budget. The name tables in this file may name franchises, collections, titles, people, studios and
// networks; nothing else in the repository may.

function checked(source: Source): Source {
  checkSource(source);
  return source;
}

function genres(...names: string[]): Source[] {
  return names.map((name) =>
    checked({ kind: "genre", name, extras: NO_EXTRAS }),
  );
}

function tags(...names: string[]): Source[] {
  return names.map((name) => checked({ kind: "tag", name, extras: NO_EXTRAS }));
}

function studioSources(...names: string[]): Source[] {
  return names.map((name) =>
    checked({ kind: "studio", name, extras: NO_EXTRAS }),
  );
}

function years(from: number, to: number): Source[] {
  return [checked({ kind: "yearRange", from, to, extras: NO_EXTRAS })];
}

function collections(...matchers: NameMatcher[]): Anchor[] {
  return matchers.map((match) => ({ kind: "collection", match }));
}

function titles(...matchers: NameMatcher[]): Anchor[] {
  return matchers.map((match) => ({ kind: "title", match }));
}

function studios(...matchers: NameMatcher[]): Anchor[] {
  return matchers.map((match) => ({ kind: "studio", match }));
}

interface FilterInput {
  readonly genres?: readonly string[];
  readonly notGenres?: readonly string[];
  readonly kind?: FilterKind;
  readonly maxRuntime?: number;
}

function filters(input: FilterInput): Filters {
  const built: Filters = {
    genres: input.genres ?? null,
    yearFrom: null,
    yearTo: null,
    minRuntimeMinutes: null,
    maxRuntimeMinutes: input.maxRuntime ?? null,
    kind: input.kind ?? null,
    extras: NO_EXTRAS,
    yearsExtras: NO_EXTRAS,
    runtimeExtras: NO_EXTRAS,
    tags: null,
    studios: null,
    notGenres: input.notGenres ?? null,
    episodeMinRuntimeMinutes: null,
    episodeMaxRuntimeMinutes: null,
    movieMinRuntimeMinutes: null,
    movieMaxRuntimeMinutes: null,
    episodeRuntimeExtras: NO_EXTRAS,
    movieRuntimeExtras: NO_EXTRAS,
  };
  checkFilters(built);
  return built;
}

/** The kids' genres every grown-up recipe leaves out (as in catalog version 2). */
const KIDS_GENRE_EXCLUSIONS: readonly Source[] = genres(...KIDS_GENRES);

/**
 * What a grown-up recipe other than an anime channel or an opt-in one also leaves out. An opt-in recipe keeps catalog
 * 2's exclusions exactly: what it holds back from the leftovers never narrows (adult-tagged anime stays held back).
 */
const ANIME_EXCLUSIONS: readonly Source[] = [
  ...genres("Anime"),
  ...tags("anime"),
];

/**
 * The genres Oddly Funny (190) needs one of: the "twist" a comedy takes. Laugh Track (102) leaves them out, so it does
 * not take Comedy County's titles on ties; Comedy County is the channel to watch when this list changes.
 */
const COMEDY_TWIST_GENRES: readonly string[] = [
  "Crime",
  "Action",
  "Mystery",
  "Fantasy",
  "Science Fiction",
  "Music",
  "Action & Adventure",
  "Sci-Fi & Fantasy",
];

/**
 * The genres Laugh Track leaves out (catalog 5): the ones that mean "not a sitcom" (animation, documentary, reality,
 * news, talk, soaps) plus `COMEDY_TWIST_GENRES`. Before catalog 5 it left out every TMDB genre but Comedy, Family and
 * Romance, so a sitcom with one more genre (Drama, Adventure, History, War, Western) had no home. The kids' genre needs
 * no entry (every grown-up recipe excludes it) and "TV Movie" does nothing under `kind = Episode`.
 *
 * Horror and Thriller go beyond the spec's example list (Animation, Documentary, Reality, News, Talk): they are kept out
 * as a tone, not a form, and are flagged for the owner's sign-off.
 */
const NOT_A_SITCOM_GENRES: readonly string[] = [
  "Animation",
  "Documentary",
  "Reality",
  "News",
  "Talk",
  "Soap",
  "Horror",
  "Thriller",
  ...COMEDY_TWIST_GENRES,
];

interface RecipeArgs {
  readonly band: Band;
  readonly n: number;
  readonly key: string;
  readonly name: string;
  readonly says: string;
  readonly sources: readonly Source[];
  readonly rating?: string;
  readonly optIn?: boolean;
  readonly anchors?: readonly Anchor[];
  readonly themeStudios?: readonly NameMatcher[];
  readonly filters?: Filters;
  readonly format?: FormatPromise;
  readonly animeOnly?: boolean;
  readonly bar?: QualifyingBar;
  /** Catalog 17 (#1154): a title the genre brings in needs an adult signal in the curation. Curation data, never in the rules. */
  readonly adultSignalOnGenreEntry?: boolean;
  /** Catalog 19 (#1030): titles whose name matches are never a candidate of the channel. Curation data, never in the rules. */
  readonly keepOutTitles?: readonly NameMatcher[];
  /** More exclusions than the recipe's default (catalog 24): sources that keep a title out, added after the default ones. */
  readonly alsoOut?: readonly Source[];
  /** No exclusions at all, as a kids recipe has: a young channel outside the Kids band that must keep what it airs. */
  readonly plain?: boolean;
  /** The season the recipe airs in (catalog 12): its pool is empty outside the window. */
  readonly season?: Season;
}

function exclusionsOf(a: RecipeArgs): readonly Source[] {
  const base: readonly Source[] =
    a.band === "kids" || a.plain === true
      ? []
      : a.animeOnly === true || a.optIn === true
        ? KIDS_GENRE_EXCLUSIONS
        : [...KIDS_GENRE_EXCLUSIONS, ...ANIME_EXCLUSIONS];
  return [...base, ...(a.alsoOut ?? [])];
}

function recipe(a: RecipeArgs): Recipe {
  return createRecipe({
    key: a.key,
    name: a.name,
    personality: a.says,
    band: a.band,
    number: a.n,
    optIn: a.optIn ?? false,
    sources: a.sources,
    exclusions: exclusionsOf(a),
    maxRating: a.rating ?? null,
    ordering: "curated",
    collectionHints: [],
    filters: a.filters ?? null,
    theme: {
      anchors: a.anchors ?? [],
      themeStudios: a.themeStudios ?? [],
      format: a.format ?? null,
      animeOnly: a.animeOnly ?? false,
      adultSignalOnGenreEntry: a.adultSignalOnGenreEntry ?? false,
      keepOutTitles: a.keepOutTitles ?? [],
    },
    qualifyingBar: a.bar,
    season: a.season,
  });
}

/**
 * The riff-show titles The Cheap Seats anchors on, and Deep Space Drift keeps out (catalog 19, #1030). Both spellings of each
 * show, as a server may hold it with spaces or run together.
 */
const RIFF_TITLES: readonly NameMatcher[] = [
  containsMatcher("Mystery Science Theater"),
  prefixMatcher("RiffTrax"),
  containsMatcher("TheMadsAreBack"),
  containsMatcher("The Mads Are Back"),
  containsMatcher("TheBestOfTheMads"),
  containsMatcher("TotalRiffOff"),
  containsMatcher("Total Riff Off"),
];

/** The British networks and studios Tea Time and Whodunit Isles share (#999). */
const BRITISH_STUDIOS: readonly NameMatcher[] = [
  prefixMatcher("BBC"),
  wordMatcher("ITV"),
  containsMatcher("Channel 4"),
  prefixMatcher("Sky One"),
  wordMatcher("Sky 1"),
  prefixMatcher("Sky Atlantic"),
  containsMatcher("U&Dave"),
  containsMatcher("Thames"),
  containsMatcher("Granada"),
  containsMatcher("Yorkshire Television"),
  containsMatcher("London Weekend"),
];

const kidsBand: readonly Recipe[] = [
  recipe({
    band: "kids",
    n: 2,
    key: "little-farm",
    name: "Little Farm",
    says: "Gentle, slow and sunny, for the very youngest viewers.",
    sources: [
      ...genres("Preschool", "Pre-school"),
      ...tags("preschool", "toddler"),
    ],
    rating: "TV-Y",
  }),
  recipe({
    band: "kids",
    n: 4,
    key: "sing-along-station",
    name: "Sing-Along Station",
    says: "Every show breaks into song, and so should you.",
    sources: [
      ...genres("Music"),
      ...tags(
        "singalong",
        "sing-along",
        "nursery rhymes",
        "musical",
        "kids music",
      ),
    ],
    rating: "G",
    anchors: collections(exactMatcher("Musicals"), exactMatcher("The Muppets")),
  }),
  recipe({
    band: "kids",
    n: 6,
    key: "saturday-morning",
    name: "Saturday Morning",
    says: "Cartoons and shorts, cereal optional.",
    sources: [
      ...genres("Animation", "Kids"),
      ...tags("cartoon", "shorts", "children"),
    ],
    rating: "TV-Y7",
    anchors: [
      ...titles(
        containsMatcher("Gummi Bears"),
        containsMatcher("DuckTales"),
        containsMatcher("Care Bears"),
        containsMatcher("Smurfs"),
        containsMatcher("Chip 'n Dale"),
        containsMatcher("TaleSpin"),
      ),
      ...studios(containsMatcher("Hanna-Barbera")),
    ],
  }),
  recipe({
    band: "kids",
    n: 8,
    key: "backyard-fort",
    name: "Backyard Fort",
    says: "Big-kid adventure: maps, mysteries and no grown-ups allowed.",
    sources: [
      ...genres("Adventure", "Action & Adventure"),
      ...tags("adventure"),
    ],
    rating: "TV-Y7",
    anchors: collections(
      exactMatcher("Dogs"),
      containsMatcher("Air Bud"),
      containsMatcher("Homeward Bound"),
      containsMatcher("White Fang"),
      containsMatcher("Old Yeller"),
    ),
  }),
  recipe({
    band: "kids",
    n: 10,
    key: "critter-channel",
    name: "Critter Channel",
    says: "Dogs, dinosaurs, ducklings and everything in between.",
    sources: tags("animals", "dogs", "dinosaurs", "pets", "nature"),
    rating: "G",
    anchors: collections(exactMatcher("Dinosaurs")),
  }),
  recipe({
    band: "kids",
    n: 12,
    key: "robot-factory",
    name: "Robot Factory",
    says: "Robots, rockets and things that go beep.",
    sources: [
      ...genres("Science Fiction", "Sci-Fi & Fantasy"),
      ...tags("robots", "space", "sci-fi"),
    ],
    rating: "TV-Y7",
  }),
  recipe({
    band: "kids",
    n: 14,
    key: "hey-science",
    name: "Hey, Science!",
    says: "Why is the sky blue? Let's find out.",
    sources: [
      ...genres("Documentary"),
      ...tags("science", "learning", "educational"),
    ],
    rating: "TV-Y7",
  }),
  recipe({
    band: "kids",
    n: 16,
    key: "pocket-heroes",
    name: "Pocket Heroes",
    says: "Capes, masks and kind-hearted saves.",
    sources: tags("superhero", "superheroes", "super hero"),
    rating: "TV-Y7",
  }),
  recipe({
    band: "kids",
    n: 18,
    key: "flipbook",
    name: "Flipbook",
    says: "Golden-oldie family films and classic cartoons.",
    sources: [...tags("classic cartoons"), ...years(1930, 1969)],
    rating: "G",
  }),
  recipe({
    band: "kids",
    n: 20,
    key: "snowglobe",
    name: "Snowglobe",
    says: "Winter holidays for small people, sprinkles included.",
    sources: tags("Christmas", "winter holiday"),
    rating: "TV-Y7",
    anchors: collections(exactMatcher("Christmas")),
    season: "christmas",
  }),
  recipe({
    band: "kids",
    n: 22,
    key: "giggle-garage",
    name: "Giggle Garage",
    says: "Silly shows, funny voices and a lot of pratfalls.",
    sources: [...genres("Comedy"), ...tags("silly", "slapstick")],
    rating: "TV-Y7",
    anchors: [
      ...collections(
        containsMatcher("Starring Mel Blanc"),
        containsMatcher("Looney"),
      ),
      ...titles(
        containsMatcher("Looney"),
        containsMatcher("Pinky and the Brain"),
        containsMatcher("Animaniacs"),
      ),
    ],
  }),
  recipe({
    band: "kids",
    n: 24,
    key: "wheels-and-whistles",
    name: "Wheels & Whistles",
    says: "Trains, trucks, diggers and anything that rolls.",
    sources: tags("trains", "trucks", "cars", "vehicles", "construction"),
    rating: "TV-Y",
  }),
  recipe({
    band: "kids",
    n: 26,
    key: "small-sleuths",
    name: "Small Sleuths",
    says: "Gentle mysteries, a case in every episode.",
    sources: [...genres("Mystery"), ...tags("detective", "mystery")],
    rating: "TV-Y7",
    anchors: [
      ...collections(containsMatcher("Scooby-Doo")),
      ...titles(containsMatcher("Scooby")),
    ],
  }),
];

const familyBand: readonly Recipe[] = [
  recipe({
    band: "family",
    n: 36,
    key: "once-upon",
    name: "Once Upon",
    says: "Fairy tales, folk tales and happily ever after.",
    sources: [...tags("fairy tale", "fairy-tale", "folk tale")],
    plain: true,
    rating: "PG",
    anchors: collections(
      containsMatcher("Fairy Tales"),
      containsMatcher("Cinderella"),
      containsMatcher("Beauty and the Beast"),
      containsMatcher("Little Mermaid"),
      containsMatcher("Shrek"),
      containsMatcher("Peter Pan"),
      containsMatcher("Alice in Wonderland"),
    ),
  }),
  recipe({
    band: "family",
    n: 39,
    key: "rainy-day-matinee",
    name: "Rainy Day Matinee",
    says: "Family films for when the weather wins.",
    sources: [...genres("Family"), ...tags("family", "family film")],
    plain: true,
    rating: "PG",
    anchors: collections(
      exactMatcher("Pixar"),
      containsMatcher("Walt Disney Animation"),
      containsMatcher("DreamWorks Animation"),
      containsMatcher("Toy Story"),
      containsMatcher("Ice Age"),
      containsMatcher("Despicable Me"),
    ),
    filters: filters({ kind: "movie" }),
  }),
  recipe({
    band: "family",
    n: 42,
    key: "little-spirits",
    name: "Little Spirits",
    says: "Family anime: small heroes, big feelings.",
    // Catalog 18 (#1031): the bare Anime genre and tag are no longer sources, so a long PG series does not flood the shelf; a
    // family anime comes in by its tag, its collection or one of these studios.
    sources: tags("family anime"),
    themeStudios: [
      containsMatcher("Studio Ghibli"),
      containsMatcher("Studio Ponoc"),
      containsMatcher("GKIDS"),
    ],
    // Anime only (catalog 8): Family is not the Kids band, so a channel that is not anime-only drops anime.
    animeOnly: true,
    plain: true,
    rating: "PG",
    anchors: collections(
      containsMatcher("Studio Ghibli"),
      containsMatcher("Hayao Miyazaki"),
    ),
  }),
  recipe({
    band: "family",
    n: 45,
    key: "spooky-sleepover",
    name: "Spooky Sleepover",
    says: "Friendly ghosts and gentle frights, flashlight under the blanket.",
    sources: tags("Halloween", "ghosts", "spooky", "friendly monsters"),
    plain: true,
    rating: "PG",
    anchors: collections(exactMatcher("Halloween")),
    season: "halloween",
  }),
  recipe({
    band: "family",
    n: 48,
    key: "popcorn-matinee",
    name: "Popcorn Matinee",
    says: "Live-action family films, popcorn in hand.",
    sources: genres("Family"),
    rating: "PG",
    filters: filters({ notGenres: ["Animation", "Anime"], kind: "movie" }),
  }),
  recipe({
    band: "family",
    n: 51,
    key: "big-screen-toons",
    name: "Big Screen Toons",
    says: "Animated features for everyone on the couch.",
    sources: genres("Animation"),
    rating: "PG",
    filters: filters({ kind: "movie" }),
  }),
  // Catalog 23 (#1018): the animation studio lot. Studios match by exact name or prefix, never by Contains, so a look-alike ("Pixar
  // Fan Films Ltd") stays out; "Pixar Animation Studios" is the company's own name. No bare Disney needle (live-action Family
  // films stay on Popcorn and Rainy Day). The PG ceiling and the Horror veto are the Family hold's, as on the neighbours; the
  // kids-genre and anime exclusions are the recipe default. No per-starter Pro mark (ADR-0023).
  recipe({
    band: "family",
    n: 54,
    key: "ink-and-paint",
    name: "Ink & Paint",
    says: "Big-screen cartoons, colored carefully inside the lines.",
    sources: studioSources("Pixar"),
    rating: "PG",
    anchors: studios(
      exactMatcher("Pixar"),
      exactMatcher("Pixar Animation Studios"),
      prefixMatcher("DreamWorks Animation"),
      prefixMatcher("Walt Disney Animation"),
    ),
    filters: filters({ kind: "movie" }),
  }),
  recipe({
    band: "family",
    n: 57,
    key: "starship-sunday",
    name: "Starship Sunday",
    says: "Rockets, aliens and big-screen space adventures, rated for the whole family.",
    sources: [
      ...genres("Science Fiction", "Sci-Fi"),
      ...tags("space opera", "space", "alien"),
    ],
    rating: "PG",
    filters: filters({ kind: "movie" }),
  }),
  recipe({
    band: "family",
    n: 60,
    key: "prime-time-pals",
    name: "Prime Time Pals",
    says: "Family series, a little something for every age.",
    sources: genres("Family"),
    rating: "PG",
    filters: filters({ kind: "episode" }),
  }),
  // Catalog 31 (#1186): the family-tier Christmas home. Snowglobe (Kids 20) is kids-only and caps at TV-Y7, so a PG Christmas film
  // (Family tier) has no home there; a Family-band recipe is grown-up, which drops the kids tier, so the two never air the same
  // title. Plain, as Spooky Sleepover is: a PG title with the Kids genre is Family tier and belongs here, so the kids-genre
  // exclusion a grown-up recipe carries would turn it away. Not in `EVER_KID_SAFE_KEYS`. The bare `holiday` tag is not a source.
  recipe({
    band: "family",
    n: 63,
    key: "fireside",
    name: "Fireside",
    says: "Family Christmas up to PG: cocoa, wool socks and a movie by the fire.",
    sources: tags("Christmas", "winter holiday"),
    plain: true,
    rating: "PG",
    season: "christmas",
  }),
];

const teenBand: readonly Recipe[] = [
  recipe({
    band: "teen",
    n: 70,
    key: "homeroom",
    name: "Homeroom",
    says: "Lockers, first loves and growing up, one bell at a time.",
    sources: tags("coming of age", "high school", "teenager"),
    rating: "TV-14",
  }),
  recipe({
    band: "teen",
    n: 73,
    key: "mask-and-mantle",
    name: "Mask & Mantle",
    says: "Capes, cowls and comic-book heroes, with a little more bite.",
    sources: tags("superhero", "based on comic"),
    rating: "TV-14",
  }),
  recipe({
    band: "teen",
    n: 76,
    key: "level-up",
    name: "Level Up",
    says: "Anime for the teens, with the volume turned up.",
    sources: [...genres("Anime"), ...tags("anime")],
    rating: "TV-14",
    animeOnly: true,
  }),
  recipe({
    band: "teen",
    n: 79,
    key: "popcorn-epic",
    name: "Popcorn Epic",
    says: "Big adventures on a big screen, no one gets out of their seat.",
    sources: genres("Science Fiction", "Fantasy", "Sci-Fi"),
    rating: "TV-14",
    filters: filters({ genres: ["Action", "Adventure"], kind: "movie" }),
  }),
  recipe({
    band: "teen",
    n: 82,
    key: "nervous-laughter",
    name: "Nervous Laughter",
    says: "Scares you can watch with a friend, and a hand to grab.",
    sources: genres("Horror"),
    rating: "TV-14",
  }),
];

const generalBand: readonly Recipe[] = [
  recipe({
    band: "general",
    n: 102,
    key: "laugh-track",
    name: "Laugh Track",
    says: "Sitcoms all day, with the laughs built in.",
    sources: [...genres("Comedy"), ...tags("sitcom", "situation comedy")],
    filters: filters({
      kind: "episode",
      maxRuntime: 35,
      notGenres: NOT_A_SITCOM_GENRES,
    }),
    format: "shortSeries",
  }),
  recipe({
    band: "general",
    n: 106,
    key: "punchline",
    name: "Punchline",
    says: "Stand-up, sketches and one-liners without the filler.",
    sources: tags(
      "stand-up",
      "stand-up comedy",
      "sketch",
      "comedy special",
      "sketch comedy",
    ),
  }),
  recipe({
    band: "general",
    n: 110,
    key: "rabbit-ears",
    name: "Vertical Hold",
    says: "Fuzzy pictures from the fifties and sixties; adjust the antenna.",
    sources: years(1950, 1969),
  }),
  recipe({
    band: "general",
    n: 114,
    key: "shag-carpet",
    name: "Shag Carpet",
    says: "The seventies: wide collars, wood panelling, bold choices.",
    sources: years(1970, 1979),
  }),
  recipe({
    band: "general",
    n: 118,
    key: "neon-decade",
    name: "Neon Decade",
    says: "Big hair, bigger synths. The eighties, loud and proud.",
    sources: years(1980, 1989),
  }),
  recipe({
    band: "general",
    n: 122,
    key: "dial-up",
    name: "Dial-Up",
    says: "The nineties, buffering gently. Please don't pick up the phone.",
    sources: years(1990, 1999),
  }),
  recipe({
    band: "general",
    n: 126,
    key: "flip-phone",
    name: "Flip Phone",
    says: "The two-thousands, snapping shut with a satisfying click.",
    sources: years(2000, 2009),
  }),
  recipe({
    band: "general",
    n: 130,
    key: "binge-row",
    name: "Binge Row",
    says: "The twenty-tens, when everything became one more episode.",
    sources: years(2010, 2019),
  }),
  recipe({
    band: "general",
    n: 134,
    key: "fresh-cut",
    name: "Fresh Cut",
    says: "This decade so far, still warm from the oven.",
    sources: years(2020, 2029),
  }),
  recipe({
    band: "general",
    n: 138,
    key: "glass-house",
    name: "Glass House",
    says: "Real people, real drama, a camera in every corner.",
    sources: [
      ...genres("Reality"),
      ...tags("reality", "reality-tv", "reality tv"),
    ],
    bar: "niche",
  }),
  recipe({
    band: "general",
    n: 142,
    key: "game-night",
    name: "Game Night",
    says: "Buzzers, big prizes and a host who loves a pun.",
    sources: [
      ...genres("Game Show"),
      ...tags("game show", "quiz", "game-show"),
    ],
  }),
  recipe({
    band: "general",
    n: 146,
    key: "couch-talk",
    name: "Couch Talk",
    says: "Hosts, guests and chat from a comfortable seat.",
    sources: [
      ...genres("Talk", "Talk Show"),
      ...tags("talk show", "chat show"),
    ],
    bar: "niche",
  }),
  recipe({
    band: "general",
    n: 150,
    key: "matinee-tears",
    name: "Matinee Tears",
    says: "Long-running soaps with secrets, slaps and plot twists.",
    sources: [...genres("Soap"), ...tags("soap opera")],
    bar: "niche",
  }),
  recipe({
    band: "general",
    n: 154,
    key: "sideline",
    name: "Sideline",
    says: "Games, highlights and underdog stories from the touchline.",
    sources: [
      ...genres("Sport"),
      ...tags("sports", "football", "baseball", "basketball", "sport"),
    ],
  }),
  recipe({
    band: "general",
    n: 158,
    key: "spoof-central",
    name: "Spoof Central",
    says: "Parodies of everything, played with a perfectly straight face.",
    sources: tags("spoof", "parody", "mockumentary", "satire"),
    anchors: collections(
      containsMatcher("Spoofs & Parodies"),
      containsMatcher("Scary Movie"),
      containsMatcher("Austin Powers"),
      containsMatcher("Mel Brooks"),
      containsMatcher("Leslie Nielsen"),
    ),
  }),
  recipe({
    band: "general",
    n: 162,
    key: "date-night",
    name: "Date Night",
    says: "Romance and rom-coms. Tissues and popcorn recommended.",
    sources: [
      ...genres("Romance"),
      ...tags("romance", "rom-com", "romcom", "romantic comedy", "romantic"),
    ],
    anchors: collections(
      containsMatcher("Valentine's Day"),
      containsMatcher("Weddings"),
    ),
  }),
  recipe({
    band: "general",
    n: 166,
    key: "open-road",
    name: "Riding Shotgun",
    says: "The passenger seat, a long highway, and a map on the dash.",
    sources: [
      ...genres("Travel"),
      ...tags("road trip", "road-trip", "travel", "road movie"),
    ],
    anchors: collections(containsMatcher("Road Trips")),
  }),
  recipe({
    band: "general",
    n: 170,
    key: "simmer",
    name: "Simmer",
    says: "Cooking, baking, and the occasional kitchen disaster.",
    sources: [...genres("Food"), ...tags("cooking", "baking", "food")],
  }),
  recipe({
    band: "general",
    n: 174,
    key: "fixer-hour",
    name: "Fixer Hour",
    says: "Renovations, makeovers and 'how hard can it be?'",
    sources: [
      ...genres("Home and Garden"),
      ...tags(
        "home improvement",
        "diy",
        "renovation",
        "home & garden",
        "home and garden",
      ),
    ],
  }),
  recipe({
    band: "general",
    n: 178,
    key: "backstage-pass",
    name: "Backstage Pass",
    says: "Concerts, music films and the stories behind the songs.",
    sources: [
      ...genres("Music"),
      ...tags("concert", "live music", "music documentary", "music video"),
    ],
    bar: "niche",
  }),
  recipe({
    band: "seasonal",
    n: 900,
    key: "always-december",
    name: "Always December",
    says: "Holiday cheer from late November to New Year, snow guaranteed.",
    season: "christmas",
    sources: tags("Christmas", "winter holiday"),
    anchors: collections(
      exactMatcher("Christmas"),
      containsMatcher("Santa Clause"),
      containsMatcher("Frosty"),
      containsMatcher("Christmas Chronicles"),
      containsMatcher("Snow Days"),
    ),
  }),
  recipe({
    band: "general",
    n: 186,
    key: "curtain-call",
    name: "Curtain Call",
    says: "Stage and screen musicals, jazz hands mandatory.",
    sources: [
      ...genres("Musical"),
      ...tags("musical", "broadway", "stage show"),
    ],
    anchors: collections(exactMatcher("Musicals")),
  }),
  recipe({
    band: "general",
    n: 190,
    key: "satire-desk",
    name: "Oddly Funny",
    says: "Comedy with a twist of something else, in half-hour bites.",
    sources: genres("Comedy"),
    filters: filters({
      genres: COMEDY_TWIST_GENRES,
      kind: "episode",
      maxRuntime: 35,
      notGenres: ["Animation"],
    }),
    format: "shortSeries",
  }),
  // Catalog 29 (#1025): grown-up nature documentaries. The tags are the source and the `Documentary` genre a filter on top, so a
  // nature-tagged drama or a kids' nature show (kids genres are excluded by `recipe`) stays out. The General exclusions (kids
  // genres, anime) come from `recipe`; no rating ceiling, no per-starter Pro mark (ADR-0023). Typical-library-only: a library
  // without a nature shelf leaves it empty.
  recipe({
    band: "general",
    n: 192,
    key: "wild-hours",
    name: "Wild Hours",
    says: "Lions, glaciers and a narrator with a soothing voice.",
    sources: tags("nature", "wildlife", "animals", "ocean"),
    filters: filters({ genres: ["Documentary"] }),
  }),
  // Catalog 21 (#1019): TMDb's stock `TV Movie` genre, read by no other starter. Movies only; the General exclusions (kids
  // genres, anime) come from `recipe`. Like every starter it is switched on by the planner when the library fills it, and
  // switching one on is Pro (ADR-0023); there is no per-starter Pro mark.
  recipe({
    band: "general",
    n: 194,
    key: "couch-premiere",
    name: "Couch Premiere",
    says: "Made-for-TV movies: tidy plots, tidy budgets, tidy endings.",
    sources: genres("TV Movie"),
    filters: filters({ kind: "movie" }),
  }),
  // Catalog 26 (#1021): short films, the `Short` genre or the `short film` tag, movies under 40 minutes. The General exclusions
  // (kids genres, anime) come from `recipe`. Niche bar (a thin lane), no rating ceiling, no per-starter Pro mark (ADR-0023).
  recipe({
    band: "general",
    n: 198,
    key: "short-stack",
    name: "Short Stack",
    says: "Short films, back to back, none long enough for a nap.",
    sources: [...genres("Short"), ...tags("short film")],
    filters: filters({ kind: "movie", maxRuntime: 40 }),
    bar: "niche",
  }),
];

const dramaBand: readonly Recipe[] = [
  recipe({
    band: "drama",
    n: 204,
    key: "prestige",
    name: "Prestige",
    says: "Slow-burn, award-hungry drama. Bring your full attention.",
    // Catalog 20 (#1033): bare Drama is no longer a source, or every long drama on a library came in. The channel is the prestige
    // tags plus the networks that make prestige drama, with a Drama filter so a comedy from the same network does not qualify on
    // the studio alone. BBC stays on Tea Time.
    sources: tags("prestige", "drama series"),
    themeStudios: [
      containsMatcher("Apple TV"),
      exactMatcher("HBO"),
      exactMatcher("HBO Max"),
      exactMatcher("AMC"),
      exactMatcher("AMC+"),
      exactMatcher("AMC Networks"),
      prefixMatcher("AMC Studios"),
      exactMatcher("FX"),
      exactMatcher("FXX"),
      prefixMatcher("FX Productions"),
    ],
    filters: filters({ genres: ["Drama"] }),
  }),
  recipe({
    band: "drama",
    n: 208,
    key: "cold-case-cable",
    name: "Cold Case Cable",
    says: "Detectives, mysteries and one unsolved case after another.",
    sources: [
      ...genres("Crime", "Mystery"),
      ...tags("detective", "whodunit", "police procedural"),
    ],
  }),
  recipe({
    band: "drama",
    n: 212,
    key: "order-in-the-court",
    name: "Order in the Court",
    says: "Lawyers, juries and a verdict before the credits.",
    sources: tags("courtroom", "legal drama", "lawyers", "lawyer", "legal"),
  }),
  recipe({
    band: "drama",
    n: 216,
    key: "code-blue",
    name: "Code Blue",
    says: "Hospital corridors, big emergencies and tired surgeons.",
    sources: tags("hospital", "medical drama", "doctors", "medical"),
  }),
  recipe({
    band: "drama",
    n: 220,
    key: "silver-screen",
    name: "Golden Age Matinee",
    says: "Golden-age matinees, in black and white, glamour intact.",
    sources: [...tags("classic film", "classic movie"), ...years(1920, 1949)],
    anchors: collections(
      containsMatcher("Starring Cary Grant"),
      containsMatcher("Starring Audrey Hepburn"),
      containsMatcher("Starring Gene Kelly"),
      containsMatcher("Starring Danny Kaye"),
      containsMatcher("Starring Bob Hope"),
      containsMatcher("Billy Wilder"),
    ),
  }),
  recipe({
    band: "drama",
    n: 224,
    key: "dead-drop",
    name: "Dead Drop",
    says: "Spies, heists and a briefcase that explodes in ten seconds.",
    sources: tags("spy", "heist", "espionage"),
    anchors: [
      ...collections(
        containsMatcher("James Bond"),
        containsMatcher("OSS 117"),
        containsMatcher("Mission: Impossible"),
        containsMatcher("Bourne"),
      ),
      ...titles(exactMatcher("Get Smart")),
    ],
    // Thriller is a filter, not a source (#998). The other genres are what the anchors carry (Get Smart and OSS 117 are
    // comedies, Bond and Bourne are action), so the filter does not drop them.
    filters: filters({
      genres: [
        "Thriller",
        "Action",
        "Adventure",
        "Action & Adventure",
        "Comedy",
      ],
    }),
  }),
  recipe({
    band: "drama",
    n: 228,
    key: "big-rumble",
    name: "Big Rumble",
    says: "Explosions, car chases and one-liners before the blast.",
    sources: [
      ...genres("Action", "Action & Adventure"),
      ...tags("action", "explosions"),
    ],
    anchors: collections(
      containsMatcher("Die Hard"),
      containsMatcher("Lethal Weapon"),
      containsMatcher("John Wick"),
      containsMatcher("Expendables"),
      containsMatcher("Fast and the Furious"),
      containsMatcher("Crank"),
      containsMatcher("Equalizer"),
      prefixMatcher("Nobody"),
      containsMatcher("Predator"),
    ),
  }),
  recipe({
    band: "drama",
    n: 232,
    key: "kung-fu-theater",
    name: "Fists & Fury",
    says: "Fists, flying kicks and dubbing that's slightly out of sync.",
    sources: [
      ...genres("Martial Arts"),
      ...tags("kung fu", "martial arts", "wuxia", "karate", "samurai"),
    ],
    anchors: collections(
      containsMatcher("Ip Man"),
      containsMatcher("Once Upon a Time in China"),
    ),
    themeStudios: [
      containsMatcher("Shaw Brothers"),
      containsMatcher("Golden Harvest"),
      containsMatcher("Film Workshop"),
      containsMatcher("Mandarin Films"),
      containsMatcher("Emperor Motion"),
      containsMatcher("Media Asia"),
      containsMatcher("Sahamongkol"),
      containsMatcher("Bona Entertainment"),
    ],
    filters: filters({
      genres: [
        "Action",
        "Adventure",
        "Drama",
        "Fantasy",
        "History",
        "Martial Arts",
      ],
      notGenres: ["Science Fiction", "Sci-Fi"],
    }),
  }),
  recipe({
    band: "drama",
    n: 236,
    key: "docs-and-dusters",
    name: "Docs & Dusters",
    says: "Documentaries and history, with plenty of archive footage.",
    // Documentary genre OR the biography tag (catalog 32, #1013). The filters are all-must-pass, so the old Documentary filter
    // could not let a biography-tagged non-Documentary title through; it is gone, and the History and documentary tags go with
    // it (History alone still does not qualify, #998: those titles only ever got in through the Documentary genre, which stays a
    // source).
    sources: [...genres("Documentary"), ...tags("biography")],
  }),
  recipe({
    band: "drama",
    n: 240,
    key: "front-lines",
    name: "Front Lines",
    says: "War stories, from the trenches to the command tent.",
    sources: [...genres("War"), ...tags("war", "world war", "military")],
    anchors: [
      ...titles(prefixMatcher("M*A*S*H")),
      ...collections(containsMatcher("Top Gun")),
    ],
    bar: "niche",
  }),
  recipe({
    band: "drama",
    n: 244,
    key: "dusty-trails",
    name: "Dusty Trails",
    says: "Westerns: horses, saloons and a showdown at noon.",
    sources: [
      ...genres("Western"),
      ...tags("western", "cowboys", "spaghetti western"),
    ],
    anchors: collections(exactMatcher("Westerns")),
    bar: "niche",
  }),
  recipe({
    band: "drama",
    n: 248,
    key: "noir-nights",
    name: "Noir Nights",
    says: "Rain-slick streets, trench coats and a narrator who's seen too much.",
    sources: [
      ...genres("Film-Noir"),
      ...tags("film noir", "noir", "film-noir"),
    ],
    anchors: collections(
      containsMatcher("Film Noir"),
      containsMatcher("Alfred Hitchcock"),
    ),
  }),
  recipe({
    band: "drama",
    n: 252,
    key: "corsets-and-candlelight",
    name: "Corsets & Candlelight",
    says: "Period dramas, grand houses and well-timed glances.",
    sources: tags("period drama", "costume drama", "regency", "historical"),
  }),
  recipe({
    band: "drama",
    n: 256,
    key: "case-files",
    name: "Case Files",
    says: "True crime, told straight and told slowly.",
    sources: tags("true crime", "true-crime", "cold case"),
  }),
  recipe({
    band: "drama",
    n: 260,
    key: "life-stories",
    name: "Life Stories",
    says: "Biopics and memoirs about people worth a feature film.",
    sources: [
      ...genres("Biography"),
      ...tags(
        "biopic",
        "biography",
        "based on a true story",
        "based on true story",
      ),
    ],
  }),
  recipe({
    band: "drama",
    n: 264,
    key: "disaster-zone",
    name: "Disaster Zone",
    says: "Earthquakes, tornadoes, volcanoes, and an ensemble cast in peril.",
    sources: tags("disaster", "natural disaster"),
  }),
  // Catalog 22 (#1020): historical epics. A History documentary stays on Docs & Dusters (notGenres), and the General exclusions
  // (kids genres, anime) come from `recipe`. No per-starter Pro mark (ADR-0023).
  recipe({
    band: "drama",
    n: 276,
    key: "banners-and-battlements",
    name: "Banners & Battlements",
    says: "Swords, sandals and a cast of thousands.",
    sources: [
      ...genres("History"),
      ...tags(
        "ancient rome",
        "roman empire",
        "ancient greece",
        "medieval",
        "knight",
      ),
    ],
    filters: filters({ notGenres: ["Documentary"] }),
  }),
  // Catalog 24 (#1017): the crime split of Cold Case. Crime without a Mystery genre and without the detective tags (`alsoOut`,
  // as exclusions); Cold Case, Dead Drop and Family Business are untouched and one-home scoring sends a title to the more
  // specific home. The General exclusions (kids genres, anime) come from `recipe`. No rating ceiling and no per-starter Pro mark
  // (ADR-0023).
  recipe({
    band: "drama",
    n: 210,
    key: "wrong-side",
    name: "Wrong Side",
    says: "Capers, hoods and cop shows that never solve a mystery.",
    sources: genres("Crime"),
    filters: filters({ notGenres: ["Mystery"] }),
    alsoOut: tags("detective", "whodunit", "police procedural"),
  }),
  // Catalog 25 (#1022): political drama, tag-only (the lane Front Lines' War & Politics reading leaves open). A Documentary stays
  // out (notGenres); the General exclusions (kids genres, anime) come from `recipe`. No rating ceiling and no per-starter Pro
  // mark (ADR-0023).
  recipe({
    band: "drama",
    n: 272,
    key: "smoke-filled-room",
    name: "Smoke-Filled Room",
    says: "Back rooms, ballots and one speech that changes everything.",
    sources: tags(
      "politics",
      "political thriller",
      "president",
      "election",
      "white house",
    ),
    filters: filters({ notGenres: ["Documentary"] }),
  }),
  // Catalog 27 (#1023): queer stories, tag-only (whole tags, matched case-insensitively). The General exclusions (kids genres,
  // anime) come from `recipe`; no other filter, no rating ceiling, no per-starter Pro mark (ADR-0023). Typical-library-only: a
  // library without the tags leaves it empty.
  recipe({
    band: "drama",
    n: 284,
    key: "out-and-about",
    name: "Out & About",
    says: "Queer stories up front, with nobody left in the margins.",
    sources: tags("lgbt", "gay", "lesbian", "transgender", "bisexual"),
  }),
];

const genreBand: readonly Recipe[] = [
  recipe({
    band: "genre",
    n: 304,
    key: "starport",
    name: "Starport",
    says: "Sci-fi: starships, aliens and science that's mostly pretend.",
    sources: [
      ...genres("Science Fiction", "Sci-Fi & Fantasy", "Sci-Fi"),
      ...tags("sci-fi", "science fiction"),
    ],
    anchors: [
      ...collections(
        containsMatcher("Star Trek"),
        containsMatcher("Star Wars"),
        containsMatcher("Space Adventures"),
        prefixMatcher("Dune"),
      ),
      ...titles(prefixMatcher("Star Trek")),
    ],
  }),
  recipe({
    band: "genre",
    n: 308,
    key: "dragons-and-doorways",
    name: "Dragons & Doorways",
    says: "Swords, spells and a quest that begins in a tavern.",
    sources: [
      ...genres("Fantasy", "Sci-Fi & Fantasy"),
      ...tags("fantasy", "sword and sorcery", "swords"),
    ],
  }),
  recipe({
    band: "genre",
    n: 312,
    key: "rubber-suit-theatre",
    name: "Rubber Suit Theatre",
    says: "Giant monsters flattening miniature cities, zip lines visible.",
    sources: tags("kaiju", "giant monsters", "giant monster", "tokusatsu"),
    anchors: collections(
      containsMatcher("Godzilla"),
      containsMatcher("Kaiju"),
      containsMatcher("Gamera"),
      exactMatcher("Giant Monsters"),
    ),
    themeStudios: [
      wordMatcher("Toho"),
      containsMatcher("Daiei"),
      containsMatcher("Tsuburaya"),
    ],
    filters: filters({
      genres: [
        "Science Fiction",
        "Horror",
        "Action",
        "Adventure",
        "Fantasy",
        "Thriller",
        "Sci-Fi & Fantasy",
        "Action & Adventure",
      ],
    }),
  }),
  recipe({
    band: "genre",
    n: 316,
    key: "midnight-projector",
    name: "The Midnight Projector",
    says: "Horror and classic monsters, best watched with the lights down.",
    sources: [
      ...genres("Horror"),
      ...tags("horror", "classic monsters", "gothic"),
    ],
    anchors: collections(
      containsMatcher("Classic Monsters"),
      containsMatcher("Hammer Films"),
      containsMatcher("Evil Dead"),
      containsMatcher("Blair Witch"),
    ),
    bar: "niche",
  }),
  recipe({
    band: "genre",
    n: 320,
    key: "the-cheap-seats",
    name: "The Cheap Seats",
    says: "Bad-movie night, with riffing on the soundtrack.",
    sources: tags("bad movie", "riffing", "riffed", "so bad it's good"),
    // Catalog 19 (#1030): the riff shows of The Mads and Total Riff Off come in by title, whatever metadata (often none) they
    // carry. A bare Batman title is not claimed: that would catch Batman films.
    anchors: [
      ...collections(exactMatcher("Bad Movies")),
      ...titles(...RIFF_TITLES),
      ...studios(containsMatcher("RiffTrax")),
    ],
  }),
  recipe({
    band: "genre",
    n: 324,
    key: "drive-in-double",
    name: "Drive-In Double",
    says: "Grindhouse, B-pictures and trailers in the intermission.",
    sources: tags(
      "b-movie",
      "b movie",
      "drive-in",
      "grindhouse",
      "exploitation",
    ),
  }),
  recipe({
    band: "genre",
    n: 328,
    key: "cape-and-cowl",
    name: "Cape & Cowl",
    says: "Superheroes, villains with schemes, and capes in the wind.",
    sources: tags("superhero", "superheroes", "comic book"),
    anchors: [
      ...collections(
        containsMatcher("Batman"),
        containsMatcher("Spider-Man"),
        containsMatcher("Superheroes"),
        containsMatcher("Marvel Studios"),
        containsMatcher("Venom"),
        containsMatcher("Guardians of the Galaxy"),
      ),
      ...titles(containsMatcher("Batman")),
    ],
  }),
  recipe({
    band: "genre",
    n: 332,
    key: "cult-following",
    name: "Cult Following",
    says: "Midnight-screening favourites, quoted word for word.",
    sources: tags("cult", "cult classic", "cult film"),
  }),
  recipe({
    band: "genre",
    n: 336,
    key: "shuffle-and-groan",
    name: "Shuffle & Groan",
    says: "The undead, the unwashed and the unlucky survivors.",
    sources: tags("zombies", "zombie", "undead"),
  }),
  recipe({
    band: "seasonal",
    n: 910,
    key: "jack-o-lantern-lounge",
    name: "Jack-o'-Lantern Lounge",
    says: "Halloween, from late September to the 31st. Candy corn not included.",
    season: "halloween",
    sources: tags("Halloween", "trick or treat"),
    anchors: collections(
      containsMatcher("Spooky Season"),
      exactMatcher("Halloween"),
      containsMatcher("Halloweentown"),
      containsMatcher("Addams Family"),
      containsMatcher("Scary Godmother"),
      containsMatcher("Hotel Transylvania"),
    ),
  }),
  recipe({
    band: "genre",
    n: 344,
    key: "campfire-tales",
    name: "Campfire Tales",
    says: "Slashers and summer camps. Don't go into the woods.",
    sources: tags("slasher", "summer camp", "slashers"),
  }),
  recipe({
    band: "genre",
    n: 348,
    key: "paradox",
    name: "Paradox",
    says: "Time travel: yesterday, tomorrow and a very tangled timeline.",
    sources: tags("time travel", "time-travel", "time loop"),
    anchors: collections(containsMatcher("Time Travel")),
  }),
  recipe({
    band: "genre",
    n: 352,
    key: "neon-rain",
    name: "Neon Rain",
    says: "Cyberpunk and dystopias, glowing in a downpour.",
    sources: tags("cyberpunk", "dystopia", "dystopian"),
  }),
  recipe({
    band: "genre",
    n: 356,
    key: "deep-space-drift",
    name: "Deep Space Drift",
    says: "Space operas and lonely spaceships, far from anywhere.",
    sources: tags("space", "space opera", "outer space"),
    anchors: [
      ...titles(
        containsMatcher("Stargate"),
        containsMatcher("Babylon 5"),
        containsMatcher("Farscape"),
        containsMatcher("Battlestar"),
      ),
      ...collections(containsMatcher("Stargate")),
    ],
    filters: filters({ genres: ["Science Fiction", "Sci-Fi & Fantasy"] }),
    // Catalog 19 (#1030): a riffed series is Science Fiction with a `space` tag but is not a space opera; it homes on The Cheap
    // Seats and cannot guest here either.
    keepOutTitles: RIFF_TITLES,
  }),
  recipe({
    band: "genre",
    n: 360,
    key: "creature-feature",
    name: "Creature Feature",
    says: "Something big in the swamp, the deep or the attic.",
    sources: tags(
      "creature feature",
      "monster movie",
      "sea monster",
      "monsters",
    ),
    anchors: collections(
      containsMatcher("Tremors"),
      containsMatcher("Critters"),
      containsMatcher("Jurassic Park"),
    ),
    filters: filters({ genres: ["Horror", "Science Fiction", "Thriller"] }),
  }),
  recipe({
    band: "genre",
    n: 364,
    key: "end-times",
    name: "End Times",
    says: "Post-apocalyptic wastelands and the last diner on Earth.",
    sources: tags(
      "post-apocalyptic",
      "post-apocalyptic future",
      "apocalypse",
      "wasteland",
    ),
  }),
  recipe({
    band: "genre",
    n: 372,
    key: "twist-ending",
    name: "Twist Ending",
    says: "Mind-benders that make you rewatch the first act.",
    sources: tags("twist ending", "mind-bender", "psychological thriller"),
  }),
  recipe({
    band: "genre",
    n: 376,
    key: "gallows-humor",
    name: "Gallows Humor",
    says: "Dark comedies for people who laugh at the wrong moments.",
    sources: tags("dark comedy", "black comedy", "gallows humor"),
  }),
  // Catalog 28 (#1024): indie films, the `Indie` genre or the `independent film` and `sundance` tags, movies only. The General
  // exclusions (kids genres, anime) come from `recipe`; no rating ceiling, no per-starter Pro mark (ADR-0023).
  // Typical-library-only: `Indie` is not a TMDB genre, so a thin library leaves it empty.
  recipe({
    band: "genre",
    n: 380,
    key: "festival-circuit",
    name: "Festival Circuit",
    says: "Indie films that did the festival rounds and never quite left.",
    sources: [...genres("Indie"), ...tags("independent film", "sundance")],
    filters: filters({ kind: "movie" }),
  }),
];

const worldBand: readonly Recipe[] = [
  recipe({
    band: "world",
    n: 404,
    key: "tokyo-after-school",
    name: "Tokyo After School",
    says: "Anime of every stripe, from the bell to bedtime.",
    sources: [...genres("Anime"), ...tags("anime")],
    animeOnly: true,
    bar: "niche",
  }),
  recipe({
    band: "world",
    n: 408,
    key: "giant-robot-hour",
    name: "Giant Robot Hour",
    says: "Mecha pilots, transforming frames and dramatic launch sequences.",
    sources: tags("mecha", "giant robot", "giant robots"),
    anchors: titles(
      containsMatcher("Macross"),
      containsMatcher("Gundam"),
      containsMatcher("Robotech"),
      containsMatcher("Evangelion"),
    ),
    animeOnly: true,
  }),
  recipe({
    band: "world",
    n: 412,
    key: "power-level",
    name: "Power Level",
    says: "Shonen battles, training arcs and shouted attack names.",
    sources: tags("shonen", "shounen", "battle anime"),
    animeOnly: true,
  }),
  recipe({
    band: "world",
    n: 416,
    key: "tea-time",
    name: "Tea Time",
    says: "British television, brewed strong with a biscuit on the side.",
    sources: tags("british", "british tv", "uk", "british comedy"),
    anchors: collections(exactMatcher("British")),
    themeStudios: BRITISH_STUDIOS,
  }),
  recipe({
    band: "world",
    n: 420,
    key: "whodunit-isles",
    name: "Whodunit Isles",
    says: "Village murders, cosy inspectors and vicars with secrets.",
    sources: tags(
      "cozy mystery",
      "cosy mystery",
      "british mystery",
      "village mystery",
    ),
    themeStudios: BRITISH_STUDIOS,
    filters: filters({ genres: ["Mystery", "Crime"] }),
  }),
  recipe({
    band: "world",
    n: 424,
    key: "continental-drift",
    name: "Continental Drift",
    says: "World cinema with subtitles; read along and travel.",
    sources: tags("foreign", "world cinema", "subtitled", "international"),
    // A first list (#999): six widely scraped non-US studios and networks, as TMDb names them (Wild Bunch and Constantin Film
    // dropped at catalog 32, the owner's call). The rules have no language field, so studios are the only portable signal. Widen
    // it only with evidence.
    themeStudios: [
      containsMatcher("Canal+"),
      containsMatcher("StudioCanal"),
      containsMatcher("Gaumont"),
      containsMatcher("Pathé"),
      containsMatcher("Rai Cinema"),
      containsMatcher("Toho"),
    ],
  }),
  recipe({
    band: "world",
    n: 428,
    key: "seoul-sundays",
    name: "Seoul Sundays",
    says: "Korean dramas: slow burns, big hearts, sudden twists.",
    sources: tags("k-drama", "kdrama", "korean drama", "korean"),
    themeStudios: [
      wordMatcher("tvN"),
      wordMatcher("JTBC"),
      wordMatcher("KBS2"),
      wordMatcher("MBC"),
      wordMatcher("SBS"),
    ],
  }),
  recipe({
    band: "world",
    n: 432,
    key: "masala-hour",
    name: "Masala Hour",
    says: "Song, dance and drama, Bollywood style.",
    sources: tags("bollywood", "hindi", "indian cinema"),
    themeStudios: [
      containsMatcher("Yash Raj"),
      containsMatcher("Dharma Productions"),
      containsMatcher("Red Chillies"),
    ],
  }),
  recipe({
    band: "world",
    n: 436,
    key: "telenovela-tonight",
    name: "Telenovela Tonight",
    says: "Passion, betrayal and cliffhangers every night.",
    sources: tags("telenovela", "latin drama", "spanish drama"),
    themeStudios: [
      containsMatcher("Televisa"),
      containsMatcher("TV Azteca"),
      containsMatcher("Telemundo"),
      containsMatcher("TV Globo"),
    ],
  }),
  recipe({
    band: "world",
    n: 440,
    key: "cherry-blossom-hour",
    name: "Cherry Blossom Hour",
    says: "Slice-of-life anime: quiet days, good tea and falling petals.",
    sources: tags("slice of life", "slice-of-life", "iyashikei"),
    animeOnly: true,
  }),
  // Catalog 30 (#1026): Nordic crime. The tags and the five networks (as TMDb writes them into Studios) are the sources, the
  // genres a filter on top, so a Nordic comedy stays out. The short names are Exact so `TV 2` does not take a `TV 2 Australia`;
  // the Finnish public broadcaster airs several channels, hence the `Yle` prefix. The General exclusions (kids genres, anime) come
  // from `recipe`; no rating ceiling, no per-starter Pro mark (ADR-0023). Typical-library-only: a library with no Nordic series
  // leaves it empty.
  recipe({
    band: "world",
    n: 444,
    key: "fjord-and-fog",
    name: "Fjord & Fog",
    says: "Nordic crime: gray skies, long coats, longer silences.",
    sources: tags("nordic noir", "scandinavia", "denmark", "sweden", "norway"),
    themeStudios: [
      exactMatcher("DR1"),
      exactMatcher("SVT1"),
      exactMatcher("NRK1"),
      prefixMatcher("Yle"),
      exactMatcher("TV 2"),
    ],
    filters: filters({ genres: ["Crime", "Mystery", "Thriller", "Drama"] }),
  }),
];

const premiumBand: readonly Recipe[] = [
  recipe({
    band: "premium",
    n: 504,
    key: "after-hours",
    name: "After Hours",
    says: "Adults only, and only if you ask for it.",
    // Catalog 14 (#1078): the pool is every Explicit title (`explicitOnly`); these sources are what a custom copy, which has no
    // such policy, keeps.
    sources: [
      ...genres(
        "Adult",
        "Erotic",
        "Erotica",
        "Hentai",
        "Porn",
        "Pornography",
        "Sexploitation",
      ),
      ...tags(
        "adult",
        "erotic",
        "18+",
        "erotica",
        "hentai",
        "pornography",
        "porn",
        "softcore",
        "sexploitation",
        "erotic movie",
      ),
    ],
    optIn: true,
  }),
  recipe({
    band: "premium",
    n: 512,
    key: "one-season-only",
    name: "One Season Only",
    says: "Miniseries and limited runs, here for one season and gone too soon.",
    sources: [
      ...genres("Mini-Series"),
      ...tags("miniseries", "mini-series", "limited series"),
    ],
  }),
  recipe({
    band: "premium",
    n: 516,
    key: "cartoons-after-dark",
    name: "Cartoons After Dark",
    says: "Animation made for adults, with grown-up language.",
    sources: [
      ...genres("Animation"),
      ...tags("adult animation", "adult cartoon", "animated sitcom"),
    ],
    anchors: [
      ...studios(
        containsMatcher("Adult Swim"),
        containsMatcher("Comedy Central"),
      ),
      ...collections(
        containsMatcher("Aqua Teen"),
        containsMatcher("Heavy Metal"),
      ),
    ],
    themeStudios: [
      containsMatcher("Adult Swim"),
      containsMatcher("Comedy Central"),
      exactMatcher("FX"),
      exactMatcher("FXX"),
      prefixMatcher("FX Productions"),
    ],
    // The grown-up hold drops only the kids tier (ADR-0028), so a kid-rated or unrated cartoon with no Family genre would come in
    // on the Animation genre alone. Catalog 17 (#1154): a title the genre brings in needs an adult signal (PG-13 / TV-14 or
    // higher) in the curation; a tag, studio or anchor entry is unchanged. Family stays out. A true minimum rating would be rules
    // format 6.
    adultSignalOnGenreEntry: true,
    filters: filters({ genres: ["Animation"], notGenres: ["Family"] }),
    bar: "niche",
  }),
  recipe({
    band: "premium",
    n: 520,
    key: "family-business",
    name: "Family Business",
    says: "Mobsters, made men and dinners that end badly.",
    sources: tags("mafia", "gangster", "mob", "organized crime"),
  }),
  recipe({
    band: "premium",
    n: 524,
    key: "anthology-hour",
    name: "Anthology Hour",
    says: "A new story every week, a new twist every time.",
    sources: tags("anthology", "anthology series"),
  }),
];

/**
 * The catalog-3 recipes, in catalog order. Declared last: it reads the bands above.
 */
export const CATALOG_V3_RECIPES: readonly Recipe[] = [
  ...kidsBand,
  ...familyBand,
  ...teenBand,
  ...generalBand,
  ...dramaBand,
  ...genreBand,
  ...worldBand,
  ...premiumBand,
];
