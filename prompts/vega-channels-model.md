Port the Channels screen's model to Vega (issue #89 part 2, spec 21). The behaviour, copy and key handling are those of the Roku
port's src/source/ui/ChannelsModel.bs (BrightScript, given read-only) and its tests tests/channelsmodel.test.brs (given
read-only). Create ONLY two NEW files: app/src/channels/channelsModel.ts and app/src/channels/channelsModel.test.ts. Do not edit
any other file. TypeScript strict, no `any`, 2 spaces, double quotes, trailing commas, SPDX header line
`// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore` first, plain-English comments. Pure: no
React, no clock (every time comes from the context), no storage, no logging. Synthetic data only in tests.

DIFFERENCE FROM ROKU: Roku rebuilds a "managed lineup" from the catalog because it has no full lineup. Vega has one: the context
gives the real Lineup (already planned, with the viewer's choices applied by app/src/channels/viewerChoices.ts applyChoices),
which holds every channel with its state ("on", "shelf", "userHidden", ...). So there is no ChannelsManagedLineup here: the rows
come straight from ctx.lineup.channels. Everything else (rows, groups, actions, panels, picker, questions, refusal copy, effects)
behaves as the Roku model does. Every change goes through the core's LineupEdits.apply (packages/core/src/engine/lineup/
lineupEdits.ts, given) with switchOnEdit / switchOffEdit / setNumberEdit / clearNumberEdit, and the stored choices after an
applied edit come from choicesAfter in app/src/channels/viewerChoices.ts (given).

Context:
  export interface ChannelsContext {
    readonly lineup: Lineup;
    /** Why an "on" channel has nothing today, by channel id text (ChannelDay.hidden from channelDays), absent when it airs. */
    readonly hidden: ReadonlyMap<string, HiddenReason>;
    readonly nowMs: bigint;
    readonly boundaryMs: bigint;
  }
Names: a channel's name is its nameOverride, else its starter recipe's name (StarterCatalog's recipe for source.recipeKey when
source.kind is "starter" or "leftovers"; read packages/core/src/engine/lineup/recipe.ts and starterCatalog.ts for the lookup),
else its id text. Kid: isKidChannel(channel) from packages/core/src/engine/lineup/kidStatus.ts. Opt-in: the starter recipe's
optIn flag (false for any other source).

Exports (mirror the Roku names in camelCase, e.g. ChannelsOpen -> openChannels):
  - types ChannelRow { id, number: number|null, name, group: "on"|"shelf"|"off", kid, optIn, reason: HiddenReason|null,
    shelfReason: ShelfReason|null, hasOverride }, ChannelsScreen (readonly fields as Roku's SCREEN: lineup, rows, choices,
    focus: string ("reset" for the Reset row), panel, choice, picker, message, confirmingReset, changed), Panel (kinds
    "actions" | "confirmOptIn" | "swap" | "number"), Picker { digits: [number, number, number], at: 0|1|2 }, Effect
    ({ kind: "save", choices } | { kind: "watch", channelId: string } | { kind: "close" } | { kind: "reset" }),
    KeyOutcome { screen, effects }.
  - rowsOf(lineup, ctx): ChannelRow[] — every channel whose state is "on", "shelf" or "userHidden", grouped On, More channels
    (shelf), Off (userHidden), each group by number with numberless last, ties in lineup order.
  - actionsOf(row), every copy function (reasonText, shelfText, choiceText, groupTitle, kidsBandText, lastOnText, noNumberText,
    failedText, rangeText, optInText, swapText, resetText): the exact wording of the Roku file.
  - openChannels(ctx, choices): ChannelsScreen — focus on the first row, else "reset".
  - channelsKey(screen, key: "up"|"down"|"left"|"right"|"OK"|"back", ctx): KeyOutcome — exactly the Roku ChannelsKey paths
    (list moves and clamps, OK opens the actions panel, the panel's choices, Watch, Switch on (with the opt-in question, Cancel
    focused), Switch off, Change number (picker: Up/Down change the focused digit wrapping 0-9, Left/Right move, OK sets,
    Back cancels), the swap question when another channel holds the number, Default number, Reset (question, Cancel
    focused), and the refusal lines). The screen passed in is never changed (return new objects). Keep the screen's rows in a
    case-sensitive Map index by id for the focus lookup (ids that differ only in case are two ids).

Tests (jest, describe/it, like app/src/channels/viewerChoices.test.ts which you can model fixtures on — read it for how it
builds a small Lineup with the core's real constructors): port the Roku test file's checks that apply here (rows and groups,
actions, texts, picker, every key path: moving and clamping, Back closes, actions panel, Watch effect, switch off and on,
the opt-in question and Cancel, consent saved only for the confirmed switch-on, the last-on refusal, change number to a free
number, the swap question and swap, the kids-band refusal for a grown-up channel, 000 refused with the range text, Default
number, Reset question and reset effect, ids differing only in case stay apart). Leave out the Roku tests about the managed
lineup and the starter catalog build.
