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
export { cleanStudioName, foldNameAscii } from "./model/nameFold";
export { RULES_LIMITS } from "./rules/vocabulary";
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

// Lineup engine, kids and scheduling surface the Vega app imports (the app never reaches into src/).
export { Ceilings, channelDays, channelDaysAsync, channelDaysKey, dayRestorer, displayName, scheduledAt } from "./engine/lineup/channelDays";
export type { ChannelDay } from "./engine/lineup/channelDays";
export { valueEquals } from "./engine/valueEquals";
export { ChannelFloors } from "./engine/lineup/channelFloors";
export { lineupDayInputs } from "./engine/lineup/dayInputs";
export { lostRepairedDay } from "./engine/lineup/lostRepair";
export { reIdMatch } from "./engine/lineup/reIdMatch";
export { repairedDay } from "./engine/lineup/repairedDay";
export { composedDay } from "./scheduler/dayTail";
export { isKidChannel } from "./engine/lineup/kidStatus";
export { isViewerMade, isViewerCustom, canHoldAddedMark, channelNumber, createLineup } from "./engine/lineup/lineup";
export type { Lineup, LineupChannel, ShelfReason } from "./engine/lineup/lineup";
export { MovedNotice } from "./engine/lineup/movedNotice";
export { LineupEdits, isOptIn, useMyCollectionsEdit, clearNumberEdit, setNumberEdit, switchOffEdit, switchOnEdit } from "./engine/lineup/lineupEdits";
export type { LineupEdit, ChannelEdit, EditOutcome, EditRefusal } from "./engine/lineup/lineupEdits";
export { LineupPlanner } from "./engine/lineup/lineupPlanner";
export { rolled } from "./engine/lineup/lineupRoll";
export { KEEP, PersistedDays, digestOf } from "./engine/lineup/persistedDays";
export type { DayAccount, DaySnapshotEvent, DayStore, StoredText } from "./engine/lineup/persistedDays";
export { BAND_NUMBERS, bandOf } from "./engine/lineup/recipe";
export type { StarterCatalogView } from "./engine/lineup/recipe";
export { RecipeResolver } from "./engine/lineup/recipeResolver";
export { givenUpMatters } from "./engine/lineup/refreshMeta";
export { pickStandIns } from "./engine/lineup/standIn";
export { StarterCatalog } from "./engine/lineup/starterCatalog";
export { pickEngineProviderIds } from "./engine/providerIdKeys";
export { StepsCancelled, isStepsCancelled, runAsync } from "./engine/stepping";
export type { StepObserver, StepOptions, Steps, YieldNow } from "./engine/stepping";
export { FAMILY_CAPS, FAMILY_CAP_CHANNELS, FAMILY_CAP_WORDS } from "./kids/familyMode";
export { kidsAllowsChannel } from "./kids/kidsAccess";
export { channelId } from "./model/channelId";
export type { ChannelId } from "./model/channelId";
export { LineupLimits } from "./model/lineupLimits";
export type { ScheduleBlock } from "./model/schedule";
export { scheduleItemProblem } from "./model/types";
export type { RuleCollection, RuleItem, RuleSeries, RuleSnapshot, ScheduleItem, ScheduleItemKind } from "./model/types";
export { crc32, crc32Update } from "./primitives/crc32";
export { Day, RunPlan } from "./scheduler/day";
export { epochNumber, epochStart } from "./scheduler/epochs";
// The generated demo library (the synthetic source and the demo guide).
export { SyntheticLibrary } from "./synthetic/syntheticLibrary";
export type { SyntheticItem } from "./synthetic/syntheticLibrary";
export { syntheticSnapshot } from "./synthetic/syntheticSnapshot";
export { decodeLineupSteps, encodeLineupSteps } from "./engine/lineup/lineupCodec";
export { kidsLockActive } from "./kids/kidsAccess";
export { CollectionNames, canonicalId } from "./model/types";
export { decodeUtf8StrictSteps } from "./primitives/utf8";
// What a channel's rules say it plays and how it runs (the properties sheet).
export type { ChannelDraft, DraftFilters, DraftSource, KeptItem, KeptOrder, OnlyKind, PlayOrder } from "./builder/channelDraft";
export { DEFAULT_FILM_CAP, DEFAULT_SERIES_CAP } from "./rules/types";
export { shownFilmCap, shownSeriesCap, showsCaps } from "./builder/channelDraft";
export { playsRowsOf } from "./builder/rulesDescription";
export type { MinuteWindow, Narrowing, PlaysItem, PlaysKind, PlaysRow, RulesDescription, ShownOrder } from "./builder/rulesDescription";
export { ChannelCeilings } from "./engine/lineup/channelCeilings";
export { channelPropertiesOf } from "./builder/channelProperties";
export type { ChannelProperties, ChannelTiming, ChannelWords } from "./builder/channelProperties";
export { channelHoldingsOf } from "./builder/channelHoldings";
export type { ChannelHoldings } from "./builder/channelHoldings";
export { TIER_NUMBERS, keepsKidCeilings, tierOfNumber } from "./builder/familyTier";
export type { FamilyTier } from "./builder/familyTier";
export { allowsCeiling, ceilingFor, ratingCeilings, ratingTier } from "./builder/draftChoices";
export { canReshuffle, draftProblem, draftProblems, hasPool, keepsReplaceable, withTier } from "./builder/draftProblems";
export type { DraftProblem } from "./builder/draftProblems";
export { draftToRules } from "./builder/draftRules";
export type { RulesTarget } from "./builder/draftRules";
export { pickerCollections, pickerGenres, pickerTags, searchTitles, sortedByName, sourceLabelsOf, studioSpellingsOf } from "./builder/catalogPicker";
export type { PickerEntry, TitleHit } from "./builder/catalogPicker";
export { previewSteps, PREVIEW_NEXT } from "./builder/channelPreview";
export type { ChannelPreview, PreviewItem, PreviewRequest, SkippedPick } from "./builder/channelPreview";
export { blankDraft, buildRefusalOf, canAddCustom, createChannel, deleteChannel, freeNumbers, lockedCustomIds, openChannel, reshuffleChannel, saveChannel, FREE_CUSTOM_CHANNELS } from "./builder/channelBuild";
export type { BuildPlan, BuildRefusal, CreateRequest, OpenRequest, OpenResult } from "./builder/channelBuild";
