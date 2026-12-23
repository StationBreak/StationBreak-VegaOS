// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { ChannelCeilings } from "../engine/lineup/channelCeilings";
import type { LineupChannel } from "../engine/lineup/lineup";
import type { StarterCatalogView } from "../engine/lineup/recipe";
import { fnv1a64 } from "../primitives/fnv1a64";
import {
  effectiveBlockLength,
  effectiveStart,
  type ChannelRules,
} from "../rules/types";
import {
  draftFromRules,
  type DraftSource,
  type KeptItem,
} from "./channelDraft";
import { describeRules, type RulesDescription } from "./rulesDescription";

// Ported from the reference's `BuiltInChannelProperties.kt` (Fire v1.0.0): what a channel's properties sheet shows of
// its rules. The state, the hidden reason and the holdings are not rules and are not here.

/** How a channel is laid out, as a viewer reads it. */
export interface ChannelTiming {
  /** The time its broadcast day starts, `HH:MM`. */
  readonly dayStart: string;
  /** The items in a block when it is more than one, else null. */
  readonly blockLength: number | null;
  /** What two TVs compare to see they are on the same lineup. */
  readonly scheduleCode: string;
}

export interface ChannelProperties {
  /** A starter's one line from the catalog; null for any other channel. */
  readonly personality: string | null;
  /** Null for a leftovers or an unreadable channel. */
  readonly description: RulesDescription | null;
  /** What a themed starter is built round, by the catalog's names. */
  readonly anchors: readonly string[];
  readonly timing: ChannelTiming | null;
  /** The ceiling a leftovers channel airs under; null for none or another kind. */
  readonly leftoversCeiling: string | null;
}

/** The library's words for what the rules store. A lookup that fails, or has no answer, leaves the stored word. */
export interface ChannelWords {
  /** The name of each source it knows; the map is keyed by the objects given. */
  readonly sourceLabels: (
    sources: readonly Omit<DraftSource, "label">[],
  ) => Promise<ReadonlyMap<Omit<DraftSource, "label">, string>>;
  /** Studios as the rules hold them (maybe folded), in the spelling the library shows. */
  readonly studioNames: (
    names: readonly string[],
  ) => Promise<ReadonlyMap<string, string>>;
}

/**
 * The schedule code of `seed`: the high 32 bits of its FNV-1a 64 digest over its decimal text, as `XXXX-XXXX`. The
 * same on every TV that holds the seed; a reshuffle changes it.
 */
export function scheduleCodeOf(seed: bigint): string {
  const digest = fnv1a64(new TextEncoder().encode(seed.toString()));
  const hex = (digest >> 32n).toString(16).padStart(8, "0").toUpperCase();
  return `${hex.slice(0, 4)}-${hex.slice(4)}`;
}

async function orNone<K, V>(
  lookup: () => Promise<ReadonlyMap<K, V>>,
): Promise<ReadonlyMap<K, V>> {
  try {
    return await lookup();
  } catch {
    return new Map();
  }
}

const keyOf = (source: Omit<DraftSource, "label">) =>
  `${source.kind}:${source.key}`;

async function describe(
  rules: ChannelRules,
  words: ChannelWords,
): Promise<RulesDescription> {
  // The words come first: they are looked up once, for the sources the draft of these rules has.
  const bare = draftFromRules(rules, (source) => source.key);
  const asked = new Map(
    [...bare.sources, ...bare.leaveOut].map(({ kind, key }) => [
      keyOf({ kind, key }),
      { kind, key },
    ]),
  );
  const found = await orNone(() => words.sourceLabels([...asked.values()]));
  const draft = draftFromRules(rules, (source) => {
    const sent = asked.get(keyOf(source));
    return (sent && found.get(sent)) ?? source.key;
  });
  const description = describeRules(rules, draft);
  const studios = [
    ...description.kept.flatMap((item) =>
      item.kind === "studioSource" || item.kind === "studioExclusion"
        ? [item.name]
        : [],
    ),
    ...description.narrowing.studios,
  ];
  if (studios.length === 0) return description;
  const shown = await orNone(() => words.studioNames([...new Set(studios)]));
  const spelled = (name: string) => shown.get(name) ?? name;
  return {
    ...description,
    kept: description.kept.map((item): KeptItem =>
      item.kind === "studioSource" || item.kind === "studioExclusion"
        ? { ...item, name: spelled(item.name) }
        : item,
    ),
    narrowing: {
      ...description.narrowing,
      studios: description.narrowing.studios.map(spelled),
    },
  };
}

/** The properties of `channel`, its sources named by `words`. */
export async function channelPropertiesOf(
  channel: LineupChannel,
  catalog: StarterCatalogView,
  words: ChannelWords,
): Promise<ChannelProperties> {
  const source = channel.source;
  const recipe =
    source.kind === "starter"
      ? catalog.recipes.find((r) => r.key === source.recipeKey)
      : undefined;
  const rules =
    source.kind === "starter" || source.kind === "custom" ? source.rules : null;
  // The ceiling shown is the one it airs under: the stricter of the recipe's and its band cap.
  const ceiling = ChannelCeilings.of(channel, catalog);
  const blockLength = rules ? effectiveBlockLength(rules.timing) : 1;
  return {
    personality: recipe?.personality ?? null,
    description: rules
      ? await describe({ ...rules, maxRating: ceiling }, words)
      : null,
    anchors: recipe?.theme?.anchors.map((anchor) => anchor.match.name) ?? [],
    timing: rules && {
      dayStart: effectiveStart(rules.timing.broadcastDay),
      blockLength: blockLength > 1 ? blockLength : null,
      scheduleCode: scheduleCodeOf(rules.seed),
    },
    leftoversCeiling: source.kind === "leftovers" ? ceiling : null,
  };
}
