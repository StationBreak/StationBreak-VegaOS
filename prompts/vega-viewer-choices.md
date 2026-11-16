Create the viewer's stored channel choices for Vega channel management (issue #89, spec 21). This is the same design as the
Roku port's src/source/app/ViewerChoices.bs (given read-only for reference, BrightScript): the app does not store the lineup,
only what the viewer chose, and applies those choices to the freshly planned lineup with the core's LineupEdits. Create ONLY
two NEW files: app/src/channels/viewerChoices.ts and app/src/channels/viewerChoices.test.ts. Do not edit any other file.
Keep the existing code style (TypeScript strict, no `any`, 2 spaces, double quotes, trailing commas, plain-English comments,
SPDX header line `// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore` first). Never log
anything. Synthetic data only in tests (ids like "starter:example-one", made-up numbers).

Imports available (read the given files for exact names):
- from "@stationbreak/core": ChannelId, channelId (packages/core/src/model/channelId.ts)
- from "@stationbreak/core/src/engine/lineup/lineup": Lineup, LineupChannel, channelNumber (if exported; check lineup.ts)
- from "@stationbreak/core/src/engine/lineup/lineupEdits": LineupEdits, switchOnEdit, switchOffEdit, setNumberEdit,
  clearNumberEdit, EditOutcome
Use the same import style that app/src/data/plan.ts uses for core engine modules.

1. Types:
   export interface ViewerChoice {
     readonly id: string;               // a channel id's text, [a-z0-9:-]{1,64}
     readonly state: "on" | "userHidden";
     readonly numberOverride: number | null; // 1..999 whole number, or null
     readonly optInConfirmed: boolean;  // the viewer confirmed switching on an opt-in (adult) channel
   }
   export type ViewerChoices = readonly ViewerChoice[];

2. Limits: export const MAX_CHOICES = 100; export const MAX_ENCODED_CHARS = 4096.

3. export function isChoiceId(text: unknown): text is string — a string matching /^[a-z0-9:-]{1,64}$/ (no newline can pass:
   use a full-match test with ^ and $ and no m flag, and also reject any string containing "\n").

4. export function checkChoices(value: unknown): ViewerChoices | null — null unless value is an array of at most MAX_CHOICES
   plain objects each with exactly the four fields, valid id (isChoiceId), state "on" or "userHidden", numberOverride null or
   an integer 1..999, optInConfirmed boolean, ids unique (exact, case-sensitive), and no two choices with the same non-null
   numberOverride. optInConfirmed true is only allowed with state "on". Returns a fresh copy (plain objects) when valid.

5. export function encodeChoices(choices: ViewerChoices): string — JSON: {"version":1,"choices":[...]} with the choices in
   id order (string compare, code units), fields in the order id, state, numberOverride, optInConfirmed. Throws RangeError if
   checkChoices fails or the result is longer than MAX_ENCODED_CHARS.

6. export function decodeChoices(text: unknown): ViewerChoices — [] for anything that is not a string, longer than
   MAX_ENCODED_CHARS, not JSON, not an object with exactly the keys version and choices, version not exactly 1, or choices
   failing checkChoices. Never throws.

7. export function choiceFor(choices: ViewerChoices, id: string): ViewerChoice | null — exact id match.

8. export function choicesAfter(previous: ViewerChoices, lineup: Lineup, switchedOnId: string | null, confirmed: boolean):
   ViewerChoices — what to store after an edit applied to `lineup`: one choice per lineup channel whose state is "on" or
   "userHidden" AND (it was chosen by the viewer: channel.chosenByViewer, or it has a numberOverride, or it is userHidden).
   Its state is the channel's state, numberOverride the channel's numberOverride. optInConfirmed is true only when the channel
   is "on" and either (switchedOnId equals its id and confirmed) or the previous choice for that id had optInConfirmed true
   and state "on". Sorted by id. At most MAX_CHOICES (keep the first MAX_CHOICES by id).

9. export function applyChoices(lineup: Lineup, choices: ViewerChoices, nowMs: bigint, boundaryMs: bigint): Lineup — the
   planned lineup with the viewer's choices applied, in this order, each through LineupEdits.apply, and an edit that is
   refused is skipped (the stored choice simply does not apply):
   a) every choice with state "userHidden": switchOffEdit;
   b) every choice with state "on" whose channel is not "on" in the lineup: switchOnEdit(id, choice.optInConfirmed);
   c) every choice with a numberOverride that differs from the channel's current number: setNumberEdit(id, number, null).
   A choice whose id is not in the lineup is skipped. Choices are applied in id order within each step.

10. Tests (jest, describe/it, like app/src/live/*.test.ts): isChoiceId (good ids, too long, upper case, space, newline, empty,
    non-string); checkChoices (valid list, each invalid field, duplicate id, duplicate number, optIn with userHidden, 101
    choices, a non-array); encode/decode round trip; decode of junk (number, null, "{", wrong version, extra key, too long)
    gives []; encode sorts by id; encode throws on an invalid list; choiceFor. For choicesAfter and applyChoices, build a small
    Lineup with the core's real constructors (read lineup.ts for createLineupChannel / starterSource or the helpers the core
    tests use in packages/core/src/engine/lineup/*.test.ts or packages/core/src/__tests__) — if building a real Lineup is
    too involved, test choicesAfter and applyChoices with a lineup produced by the real planner the way
    app/src/data/plan.test.ts or app/src/runEngine.test.ts does (read them), and assert: a userHidden choice switches that
    channel off; a number choice moves it; an unknown id is ignored; a refused edit (e.g. switching off the last on channel)
    is skipped without throwing; choicesAfter keeps optInConfirmed only for the confirmed switch-on and drops it once the
    channel is off.
