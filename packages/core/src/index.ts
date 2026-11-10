export const CORE_VERSION = "0.0.0";

export { splitmix64 } from "./primitives/splitmix64";
export { fnv1a64 } from "./primitives/fnv1a64";
export { normaliseId, strictId } from "./primitives/canonicalId";
export { floorDiv, floorMod, epochOf } from "./primitives/epochs";
export type { BroadcastDay } from "./primitives/epochs";
export { GAMMA, epochSeed, parseSeed, autoSeed } from "./primitives/seeds";
export type { SeedKind } from "./primitives/seeds";
export {
  normaliseRating,
  ratingRank,
  isMovieEligible,
  isEpisodeEligible,
} from "./rules/rating";
export type { SeriesState } from "./rules/rating";
export { readRulesBytes, readRulesText } from "./rules/reader";
export type { RulesResult } from "./rules/reader";
export { parseStrictJson, parseStrictJsonBytes } from "./rules/strictJson";
export type { ChannelRules } from "./rules/types";
