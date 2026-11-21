// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { KIDS_GENRES } from "../engine/kidHold";
import {
  bandOf,
  createRecipe,
  type Band,
  type LeftoversRecipe,
  type Recipe,
} from "../engine/lineup/recipe";
import { NO_EXTRAS, checkSource, type Source } from "../rules/types";
import type { OrderingMode } from "../rules/vocabulary";

// Catalog version 2 as it shipped (spec 12, spec 18), moved here from `StarterCatalog` when catalog 3 went live
// (CatalogV2Recipes.kt, a test file in the reference).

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

function years(from: number, to: number): Source[] {
  return [checked({ kind: "yearRange", from, to, extras: NO_EXTRAS })];
}

/**
 * The genres every grown-up recipe (anything outside the Kids band) leaves out, from catalog version 2: the spellings
 * the kid hold takes as made for children, so what a kid channel takes no grown-up channel airs.
 */
const KIDS_GENRE_EXCLUSIONS: readonly Source[] = genres(...KIDS_GENRES);

interface RecipeArgs {
  readonly band: Band;
  readonly n: number;
  readonly key: string;
  readonly name: string;
  readonly says: string;
  readonly sources: readonly Source[];
  readonly rating?: string;
  readonly hints?: readonly string[];
  readonly order?: OrderingMode;
  readonly optIn?: boolean;
}

function recipe(a: RecipeArgs): Recipe {
  return createRecipe({
    key: a.key,
    name: a.name,
    personality: a.says,
    // Catalog 2's Kids band was 1 to 99; since catalog 8 a number from 34 on is in the Family or Teen band.
    band: a.band === "kids" ? (bandOf(a.n) ?? a.band) : a.band,
    number: a.n,
    optIn: a.optIn ?? false,
    sources: a.sources,
    exclusions: a.band === "kids" ? [] : KIDS_GENRE_EXCLUSIONS,
    maxRating: a.rating ?? null,
    ordering: a.order ?? null,
    collectionHints: a.hints ?? [],
  });
}

const TV_Y = "TV-Y";
const TV_Y7 = "TV-Y7";

const kidsBand: readonly Recipe[] = [
  recipe({
    band: "kids",
    n: 4,
    key: "little-farm",
    name: "Little Farm",
    says: "Gentle, slow and sunny, for the very youngest viewers.",
    sources: [...tags("preschool", "toddler"), ...genres("Preschool")],
    rating: TV_Y,
  }),
  recipe({
    band: "kids",
    n: 8,
    key: "sing-along-station",
    name: "Sing-Along Station",
    says: "Every show breaks into song, and so should you.",
    sources: [
      ...genres("Musical", "Music", "Kids Music"),
      ...tags("singalong", "sing-along", "nursery rhymes"),
    ],
    rating: "G",
  }),
  recipe({
    band: "kids",
    n: 12,
    key: "once-upon",
    name: "Once Upon",
    says: "Fairy tales, folk tales and happily ever after.",
    sources: [
      ...genres("Fairy Tale", "Fantasy"),
      ...tags("fairy tale", "fairy-tale", "folk tale"),
    ],
    rating: "PG",
    hints: ["Fairy Tales"],
  }),
  recipe({
    band: "kids",
    n: 16,
    key: "saturday-morning",
    name: "Saturday Morning",
    says: "Cartoons and shorts, cereal optional.",
    sources: [
      ...genres("Animation", "Cartoon", "Kids", "Children"),
      ...tags("cartoon", "shorts"),
    ],
    rating: TV_Y7,
  }),
  recipe({
    band: "kids",
    n: 20,
    key: "backyard-fort",
    name: "Backyard Fort",
    says: "Big-kid adventure: maps, mysteries and no grown-ups allowed.",
    sources: [
      ...genres("Adventure", "Kids", "Children", "Action & Adventure"),
      ...tags("adventure"),
    ],
    rating: TV_Y7,
  }),
  recipe({
    band: "kids",
    n: 24,
    key: "critter-channel",
    name: "Critter Channel",
    says: "Dogs, dinosaurs, ducklings and everything in between.",
    sources: [
      ...genres("Animals", "Nature"),
      ...tags("animals", "dogs", "dinosaurs", "pets"),
    ],
    rating: "G",
    hints: ["Dinosaurs"],
  }),
  recipe({
    band: "kids",
    n: 28,
    key: "robot-factory",
    name: "Robot Factory",
    says: "Robots, rockets and things that go beep.",
    sources: [
      ...genres("Science Fiction", "Sci-Fi", "Sci-Fi & Fantasy", "Kids"),
      ...tags("robots", "space"),
    ],
    rating: TV_Y7,
  }),
  recipe({
    band: "kids",
    n: 32,
    key: "hey-science",
    name: "Hey, Science!",
    says: "Why is the sky blue? Let's find out.",
    sources: [
      ...genres("Educational", "Documentary", "Science"),
      ...tags("science", "learning", "educational"),
    ],
    rating: TV_Y7,
  }),
  recipe({
    band: "kids",
    n: 36,
    key: "rainy-day-matinee",
    name: "Rainy Day Matinee",
    says: "Family films for when the weather wins.",
    sources: [...genres("Family"), ...tags("family", "family film")],
    rating: "PG",
  }),
  recipe({
    band: "kids",
    n: 40,
    key: "little-spirits",
    name: "Little Spirits",
    says: "Family anime: small heroes, big feelings.",
    sources: [
      ...genres("Anime", "Animation"),
      ...tags("anime", "family anime"),
    ],
    rating: "PG",
  }),
  recipe({
    band: "kids",
    n: 44,
    key: "lights-out",
    name: "Lights Out",
    says: "Calm, quiet and sleepy. The bedtime channel.",
    sources: tags("bedtime", "calm", "lullaby", "relaxing"),
    rating: TV_Y,
  }),
  recipe({
    band: "kids",
    n: 48,
    key: "pocket-heroes",
    name: "Pocket Heroes",
    says: "Capes, masks and kind-hearted saves.",
    sources: [
      ...genres("Superhero"),
      ...tags("superhero", "superheroes", "super hero"),
    ],
    rating: TV_Y7,
  }),
  recipe({
    band: "kids",
    n: 52,
    key: "flipbook",
    name: "Flipbook",
    says: "Golden-oldie family films and classic cartoons.",
    sources: [...years(1930, 1969), ...tags("classic cartoons")],
    rating: "G",
  }),
  recipe({
    band: "kids",
    n: 56,
    key: "snowglobe",
    name: "Snowglobe",
    says: "Winter holidays for small people, sprinkles included.",
    sources: tags("Christmas", "holiday", "winter holiday"),
    rating: "G",
    hints: ["Christmas"],
  }),
  recipe({
    band: "kids",
    n: 60,
    key: "giggle-garage",
    name: "Giggle Garage",
    says: "Silly shows, funny voices and a lot of pratfalls.",
    sources: [
      ...genres("Comedy", "Kids", "Children"),
      ...tags("silly", "slapstick"),
    ],
    rating: TV_Y7,
  }),
  recipe({
    band: "kids",
    n: 64,
    key: "wheels-and-whistles",
    name: "Wheels & Whistles",
    says: "Trains, trucks, diggers and anything that rolls.",
    sources: tags("trains", "trucks", "cars", "vehicles", "construction"),
    rating: TV_Y,
  }),
  recipe({
    band: "kids",
    n: 68,
    key: "small-sleuths",
    name: "Small Sleuths",
    says: "Gentle mysteries, a case in every episode.",
    sources: [...genres("Mystery", "Family"), ...tags("detective", "mystery")],
    rating: "PG",
  }),
  recipe({
    band: "kids",
    n: 72,
    key: "tall-tales-club",
    name: "Tall Tales Club",
    says: "Pirates, explorers and stories that grow in the telling.",
    sources: [
      ...genres("Adventure", "Family"),
      ...tags("pirates", "explorers", "treasure"),
    ],
    rating: "PG",
  }),
  recipe({
    band: "kids",
    n: 76,
    key: "spooky-sleepover",
    name: "Spooky Sleepover",
    says: "Friendly ghosts and gentle frights, flashlight under the blanket.",
    sources: tags("Halloween", "ghosts", "spooky", "friendly monsters"),
    rating: "PG",
    hints: ["Halloween"],
  }),
  recipe({
    band: "kids",
    n: 80,
    key: "tiny-chefs",
    name: "Tiny Chefs",
    says: "Messy kitchens, cooking and baking, small aprons.",
    sources: [
      ...genres("Food", "Cooking"),
      ...tags("cooking", "baking", "kids cooking"),
    ],
    rating: "G",
  }),
];

const generalBand: readonly Recipe[] = [
  recipe({
    band: "general",
    n: 102,
    key: "laugh-track",
    name: "Laugh Track",
    says: "Sitcoms all day, with the laughs built in.",
    sources: [
      ...genres("Comedy", "Sitcom"),
      ...tags("sitcom", "situation comedy"),
    ],
  }),
  recipe({
    band: "general",
    n: 106,
    key: "punchline",
    name: "Punchline",
    says: "Stand-up, sketches and one-liners without the filler.",
    sources: [
      ...genres("Stand-Up", "Sketch Comedy"),
      ...tags("stand-up", "sketch", "comedy special"),
    ],
  }),
  recipe({
    band: "general",
    n: 110,
    key: "rabbit-ears",
    name: "Rabbit Ears",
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
      ...genres("Reality", "Reality-TV", "Reality TV"),
      ...tags("reality"),
    ],
  }),
  recipe({
    band: "general",
    n: 142,
    key: "game-night",
    name: "Game Night",
    says: "Buzzers, big prizes and a host who loves a pun.",
    sources: [
      ...genres("Game Show", "Game-Show"),
      ...tags("game show", "quiz"),
    ],
  }),
  recipe({
    band: "general",
    n: 146,
    key: "couch-talk",
    name: "Couch Talk",
    says: "Hosts, guests and chat from a comfortable seat.",
    sources: [
      ...genres("Talk Show", "Talk"),
      ...tags("talk show", "chat show", "late night"),
    ],
  }),
  recipe({
    band: "general",
    n: 150,
    key: "matinee-tears",
    name: "Matinee Tears",
    says: "Long-running soaps with secrets, slaps and plot twists.",
    sources: [
      ...genres("Soap", "Soap Opera"),
      ...tags("soap opera", "telenovela"),
    ],
    order: "chronological",
  }),
  recipe({
    band: "general",
    n: 154,
    key: "sideline",
    name: "Sideline",
    says: "Games, highlights and underdog stories from the touchline.",
    sources: [
      ...genres("Sports", "Sport"),
      ...tags("sports", "football", "baseball", "basketball"),
    ],
  }),
  recipe({
    band: "general",
    n: 158,
    key: "spoof-central",
    name: "Spoof Central",
    says: "Parodies of everything, played with a perfectly straight face.",
    sources: [
      ...genres("Parody", "Spoof", "Satire"),
      ...tags("spoof", "parody", "mockumentary"),
    ],
  }),
  recipe({
    band: "general",
    n: 162,
    key: "date-night",
    name: "Date Night",
    says: "Romance and rom-coms. Tissues and popcorn recommended.",
    sources: [
      ...genres("Romance", "Romantic Comedy", "Romantic"),
      ...tags("romance", "rom-com", "romcom"),
    ],
  }),
  recipe({
    band: "general",
    n: 166,
    key: "open-road",
    name: "Open Road",
    says: "Road trips, travel diaries and a very long highway.",
    sources: [
      ...genres("Travel", "Road Movie"),
      ...tags("road trip", "road-trip", "travel"),
    ],
  }),
  recipe({
    band: "general",
    n: 170,
    key: "simmer",
    name: "Simmer",
    says: "Cooking, baking, and the occasional kitchen disaster.",
    sources: [
      ...genres("Food", "Cooking"),
      ...tags("cooking", "baking", "food"),
    ],
  }),
  recipe({
    band: "general",
    n: 174,
    key: "fixer-hour",
    name: "Fixer Hour",
    says: "Renovations, makeovers and 'how hard can it be?'",
    sources: [
      ...genres("Home & Garden", "Home and Garden"),
      ...tags("home improvement", "diy", "renovation"),
    ],
  }),
  recipe({
    band: "general",
    n: 178,
    key: "backstage-pass",
    name: "Backstage Pass",
    says: "Concerts, music films and the stories behind the songs.",
    sources: [
      ...genres("Music", "Music Video", "Concert"),
      ...tags("concert", "live music", "music documentary"),
    ],
  }),
  recipe({
    band: "general",
    n: 182,
    key: "always-december",
    name: "Always December",
    says: "Holiday cheer on every day of the year, snow guaranteed.",
    sources: [
      ...genres("Holiday"),
      ...tags("Christmas", "holiday", "winter holiday"),
    ],
    hints: ["Christmas"],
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
  }),
];

const dramaBand: readonly Recipe[] = [
  recipe({
    band: "drama",
    n: 204,
    key: "prestige",
    name: "Prestige",
    says: "Slow-burn, award-hungry drama. Bring your full attention.",
    sources: [...genres("Drama"), ...tags("prestige", "drama series")],
  }),
  recipe({
    band: "drama",
    n: 208,
    key: "cold-case-cable",
    name: "Cold Case Cable",
    says: "Detectives, mysteries and one unsolved case after another.",
    sources: [
      ...genres("Crime", "Mystery", "Detective"),
      ...tags("detective", "whodunit", "police procedural"),
    ],
  }),
  recipe({
    band: "drama",
    n: 212,
    key: "order-in-the-court",
    name: "Order in the Court",
    says: "Lawyers, juries and a verdict before the credits.",
    sources: [
      ...genres("Legal", "Courtroom"),
      ...tags("courtroom", "legal drama", "lawyers"),
    ],
  }),
  recipe({
    band: "drama",
    n: 216,
    key: "code-blue",
    name: "Code Blue",
    says: "Hospital corridors, big emergencies and tired surgeons.",
    sources: [
      ...genres("Medical"),
      ...tags("hospital", "medical drama", "doctors"),
    ],
  }),
  recipe({
    band: "drama",
    n: 220,
    key: "silver-screen",
    name: "Silver Screen",
    says: "Old Hollywood in black and white, the glamour intact.",
    sources: [...years(1920, 1959), ...tags("classic film", "classic movie")],
  }),
  recipe({
    band: "drama",
    n: 224,
    key: "dead-drop",
    name: "Dead Drop",
    says: "Spies, heists and a briefcase that explodes in ten seconds.",
    sources: [
      ...genres("Spy", "Thriller", "Espionage"),
      ...tags("spy", "heist", "espionage"),
    ],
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
  }),
  recipe({
    band: "drama",
    n: 232,
    key: "kung-fu-theater",
    name: "Kung Fu Theater",
    says: "Fists, flying kicks and dubbing that's slightly out of sync.",
    sources: [
      ...genres("Martial Arts"),
      ...tags("kung fu", "martial arts", "wuxia", "karate"),
    ],
  }),
  recipe({
    band: "drama",
    n: 236,
    key: "docs-and-dusters",
    name: "Docs & Dusters",
    says: "Documentaries and history, with plenty of archive footage.",
    sources: [
      ...genres("Documentary", "History", "Biography"),
      ...tags("documentary", "history"),
    ],
  }),
  recipe({
    band: "drama",
    n: 240,
    key: "front-lines",
    name: "Front Lines",
    says: "War stories, from the trenches to the command tent.",
    sources: [
      ...genres("War", "War & Politics", "Military"),
      ...tags("war", "world war"),
    ],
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
    hints: ["Westerns"],
  }),
  recipe({
    band: "drama",
    n: 248,
    key: "noir-nights",
    name: "Noir Nights",
    says: "Rain-slick streets, trench coats and a narrator who's seen too much.",
    sources: [
      ...genres("Film Noir", "Film-Noir", "Noir"),
      ...tags("film noir", "noir"),
    ],
    hints: ["Film Noir"],
  }),
  recipe({
    band: "drama",
    n: 252,
    key: "corsets-and-candlelight",
    name: "Corsets & Candlelight",
    says: "Period dramas, grand houses and well-timed glances.",
    sources: [
      ...genres("Period Drama", "Costume Drama", "Historical"),
      ...tags("period drama", "costume drama", "regency"),
    ],
  }),
  recipe({
    band: "drama",
    n: 256,
    key: "case-files",
    name: "Case Files",
    says: "True crime, told straight and told slowly.",
    sources: [
      ...genres("True Crime"),
      ...tags("true crime", "true-crime", "cold case"),
    ],
  }),
  recipe({
    band: "drama",
    n: 260,
    key: "life-stories",
    name: "Life Stories",
    says: "Biopics and memoirs about people worth a feature film.",
    sources: [
      ...genres("Biography", "Biopic"),
      ...tags("biopic", "biography", "based on a true story"),
    ],
  }),
  recipe({
    band: "drama",
    n: 264,
    key: "disaster-zone",
    name: "Disaster Zone",
    says: "Earthquakes, tornadoes, volcanoes, and an ensemble cast in peril.",
    sources: [
      ...genres("Disaster"),
      ...tags("disaster", "natural disaster", "survival"),
    ],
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
      ...genres("Science Fiction", "Sci-Fi", "Sci-Fi & Fantasy"),
      ...tags("sci-fi", "science fiction"),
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
    hints: ["Kaiju", "Giant Monsters"],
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
  }),
  recipe({
    band: "genre",
    n: 320,
    key: "the-cheap-seats",
    name: "The Cheap Seats",
    says: "Bad-movie night, with riffing on the soundtrack.",
    sources: tags("bad movie", "riffing", "riffed", "so bad it's good"),
    hints: ["Bad Movies"],
  }),
  recipe({
    band: "genre",
    n: 324,
    key: "drive-in-double",
    name: "Drive-In Double",
    says: "Grindhouse, B-pictures and trailers in the intermission.",
    sources: [
      ...genres("Exploitation"),
      ...tags("b-movie", "drive-in", "grindhouse", "exploitation"),
    ],
  }),
  recipe({
    band: "genre",
    n: 328,
    key: "cape-and-cowl",
    name: "Cape & Cowl",
    says: "Superheroes, villains with schemes, and capes in the wind.",
    sources: [
      ...genres("Superhero"),
      ...tags("superhero", "superheroes", "comic book"),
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
    band: "genre",
    n: 340,
    key: "jack-o-lantern-lounge",
    name: "Jack-o'-Lantern Lounge",
    says: "Halloween, all year round. Candy corn not included.",
    sources: tags("Halloween", "trick or treat"),
    hints: ["Halloween"],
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
  }),
  recipe({
    band: "genre",
    n: 352,
    key: "neon-rain",
    name: "Neon Rain",
    says: "Cyberpunk and dystopias, glowing in a downpour.",
    sources: tags("cyberpunk", "dystopia", "dystopian", "neo-noir"),
  }),
  recipe({
    band: "genre",
    n: 356,
    key: "deep-space-drift",
    name: "Deep Space Drift",
    says: "Space operas and lonely spaceships, far from anywhere.",
    sources: tags("space", "space opera", "outer space"),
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
  }),
  recipe({
    band: "genre",
    n: 364,
    key: "end-times",
    name: "End Times",
    says: "Post-apocalyptic wastelands and the last diner on Earth.",
    sources: tags("post-apocalyptic", "apocalypse", "wasteland", "survival"),
  }),
  recipe({
    band: "genre",
    n: 368,
    key: "haunted-house",
    name: "Haunted House",
    says: "Ghosts, spirits and noises in the night.",
    sources: [
      ...genres("Supernatural"),
      ...tags("ghost", "ghosts", "paranormal", "haunted"),
    ],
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
];

const worldBand: readonly Recipe[] = [
  recipe({
    band: "world",
    n: 404,
    key: "tokyo-after-school",
    name: "Tokyo After School",
    says: "Anime of every stripe, from the bell to bedtime.",
    sources: [...genres("Anime"), ...tags("anime")],
  }),
  recipe({
    band: "world",
    n: 408,
    key: "giant-robot-hour",
    name: "Giant Robot Hour",
    says: "Mecha pilots, transforming frames and dramatic launch sequences.",
    sources: [
      ...genres("Mecha"),
      ...tags("mecha", "giant robot", "giant robots"),
    ],
  }),
  recipe({
    band: "world",
    n: 412,
    key: "power-level",
    name: "Power Level",
    says: "Shonen battles, training arcs and shouted attack names.",
    sources: tags("shonen", "shounen", "battle anime"),
  }),
  recipe({
    band: "world",
    n: 416,
    key: "tea-time",
    name: "Tea Time",
    says: "British television, brewed strong with a biscuit on the side.",
    sources: tags("british", "british tv", "uk", "british comedy"),
    hints: ["British"],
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
  }),
  recipe({
    band: "world",
    n: 424,
    key: "continental-drift",
    name: "Continental Drift",
    says: "World cinema with subtitles; read along and travel.",
    sources: [
      ...genres("Foreign"),
      ...tags("foreign", "world cinema", "subtitled", "international"),
    ],
  }),
  recipe({
    band: "world",
    n: 428,
    key: "seoul-sundays",
    name: "Seoul Sundays",
    says: "Korean dramas: slow burns, big hearts, sudden twists.",
    sources: tags("k-drama", "kdrama", "korean drama", "korean"),
  }),
  recipe({
    band: "world",
    n: 432,
    key: "masala-hour",
    name: "Masala Hour",
    says: "Song, dance and drama, Bollywood style.",
    sources: tags("bollywood", "hindi", "indian cinema"),
  }),
  recipe({
    band: "world",
    n: 436,
    key: "telenovela-tonight",
    name: "Telenovela Tonight",
    says: "Passion, betrayal and cliffhangers every night.",
    sources: tags("telenovela", "latin drama", "spanish drama"),
  }),
  recipe({
    band: "world",
    n: 440,
    key: "cherry-blossom-hour",
    name: "Cherry Blossom Hour",
    says: "Slice-of-life anime: quiet days, good tea and falling petals.",
    sources: tags("slice of life", "slice-of-life", "iyashikei"),
  }),
];

const premiumBand: readonly Recipe[] = [
  recipe({
    band: "premium",
    n: 504,
    key: "after-hours",
    name: "After Hours",
    says: "Adults only, and only if you ask for it.",
    sources: [
      ...genres("Adult", "Erotic", "Erotica"),
      ...tags("adult", "erotic", "18+"),
    ],
    optIn: true,
  }),
  recipe({
    band: "premium",
    n: 508,
    key: "graveyard-shift",
    name: "Graveyard Shift",
    says: "Late-night oddities for insomniacs and night owls.",
    sources: tags("late night", "midnight movie", "insomnia"),
  }),
  recipe({
    band: "premium",
    n: 512,
    key: "one-season-only",
    name: "One Season Only",
    says: "Miniseries and limited runs, told in order and gone too soon.",
    sources: [
      ...genres("Mini-Series", "Miniseries"),
      ...tags("miniseries", "mini-series", "limited series"),
    ],
    order: "chronological",
  }),
  recipe({
    band: "premium",
    n: 516,
    key: "cartoons-after-dark",
    name: "Cartoons After Dark",
    says: "Animation made for adults, with grown-up language.",
    sources: tags("adult animation", "adult cartoon", "animated sitcom"),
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
    sources: [...genres("Anthology"), ...tags("anthology", "anthology series")],
  }),
  recipe({
    band: "premium",
    n: 528,
    key: "satire-desk",
    name: "Satire Desk",
    says: "Fake news, real laughs and a thick skin required.",
    sources: tags("satire", "political satire", "news satire"),
  }),
  recipe({
    band: "premium",
    n: 532,
    key: "directors-chair",
    name: "Director's Chair",
    says: "Director's cuts, commentary and the making of it all.",
    sources: tags(
      "director's cut",
      "making of",
      "behind the scenes",
      "extended cut",
    ),
  }),
];

/**
 * The catalog-2 recipes, in catalog order. Declared last: it reads the bands above.
 */
export const CATALOG_V2_RECIPES: readonly Recipe[] = [
  ...kidsBand,
  ...generalBand,
  ...dramaBand,
  ...genreBand,
  ...worldBand,
  ...premiumBand,
];

/** Catalog 2's leftovers: the kids one at 99 (the Kids band was 1 to 99 then), the grown-up one at 199. */
export const CATALOG_V2_LEFTOVERS: readonly LeftoversRecipe[] = [
  {
    key: "kids-odds-and-ends",
    name: "Kids' Odds & Ends",
    personality: "Synthetic.",
    number: 99,
    maxRating: "PG",
  },
  {
    key: "odds-and-ends",
    name: "Odds & Ends",
    personality: "Synthetic.",
    number: 199,
    maxRating: null,
  },
];
