export const CORE_VERSION = "0.0.0";

export { splitmix64 } from "./primitives/splitmix64";
export { fnv1a64 } from "./primitives/fnv1a64";
export { normaliseId, strictId } from "./primitives/canonicalId";
export { decodeUtf8Strict } from "./primitives/utf8";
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

// Server-client surface (model and ports) for packages/jellyfin.
export * from "./model/serverAddress";
export * from "./model/scheme";
export * from "./model/secrets";
export * from "./model/session";
export * from "./model/serverInfo";
export * from "./model/clientIdentity";
export {
  checkCleartext,
  CleartextGate,
  CleartextNotConfirmed as CleartextGateError,
} from "./model/cleartextGate";
export * from "./model/certificates";
export { imageMimeOf } from "./model/imageKind";
export * from "./ports/mediaServer";
export * from "./ports/mediaServerError";
export * from "./ports/serverResult";
export * from "./ports/deviceId";
export * from "./ports/secretStore";
export * from "./ports/sessionRepository";
export * from "./model/storedSessionCodec";
export * from "./model/ids";
export {
  isWhitespace,
  trimEndWhitespace,
  trimWhitespace,
} from "./model/kotlinText";
export { classifyHost, type HostClass } from "./model/hostClassifier";
export { concealObject } from "./model/concealed";
export type { QuickConnectState } from "./ports/quickConnectState";
export { canonicalIdOrNull } from "./model/types";
export type { CanonicalId, Library, LibraryKind } from "./model/types";
export { cleanStudioName } from "./model/nameFold";
export type { ItemKind, MediaItem } from "./model/types";
export { MAX_PAGE_SIZE } from "./ports/mediaServer";
export type { Instant } from "./ports/mediaServer";
export type {
  ItemPage,
  LibraryItemsPage,
  ItemIdPage,
  SeriesInfo,
  SeriesPage,
  CollectionInfo,
  CollectionPage,
  CollectionMember,
  CollectionMemberKind,
  CollectionMemberPage,
} from "./model/types";
export * from "./model/codecs";
export * from "./model/deviceCapabilities";
export * from "./model/playback";
export * from "./model/route";
export * from "./model/languageCodes";
export * from "./model/trackFlags";
export * from "./model/libraryAccount";
export * from "./tracks/trackChoiceStore";
// The in-memory store for tests, beside the port it stands in for (as InMemorySecretStore is).
export * from "./testing/inMemoryTrackChoiceStore";
export * from "./tracks/trackCarry";
export * from "./tracks/trackPickers";
export * from "./kids/kidsLockState";
export * from "./kids/lock";
export * from "./kids/hours";

// The lineup file (Fire's format, spec 12): read and written by the one codec.
export {
  decodeLineup,
  encodeLineup,
  VERSION as LINEUP_FILE_VERSION,
} from "./engine/lineup/lineupCodec";
export type { DecodedLineup } from "./engine/lineup/lineupCodec";
export { refreshMeta } from "./engine/lineup/refreshMeta";
export type { RefreshMeta } from "./engine/lineup/refreshMeta";
