Let the Vega app re-plan a loaded lineup with new viewer channel choices, without fetching the library again (issue #89,
part 3b-1). Edit ONLY app/src/data/plan.ts, app/src/runEngine.ts and app/src/data/serverSource.ts, and add ONE new test
file app/src/data/replan.test.ts. Keep the code style (TypeScript strict, no any, 2 spaces, double quotes, trailing
commas, plain-English comments). Never log anything. Synthetic data only in tests.

1. plan.ts:
   - Add to `interface LiveData` two fields:
       /** The next broadcast day's start after the moment the lineup was planned for; the channel edits need it. */
       readonly boundaryMs: bigint;
       /** The same snapshot planned again at `nowMs` with `choices` applied: what the Channels screen asks for on close. */
       readonly replan: (choices: ViewerChoices, nowMs: bigint) => Planned;
   - In `planAndBuild`, return `boundaryMs` (the value it already computes) and `replan: (choices, nowMs) =>
     planAndBuild(snapshot, names, { ...args, choices, nowMs })`.
   - Add an exported function `hiddenReasons(days: readonly ChannelDay[]): Map<string, string>`: for each day whose
     `hidden` is not null, `day.channel.id.value` -> `day.hidden`. (The Channels screen's ChannelsContext.hidden.)

2. runEngine.ts `runEngine` and serverSource.ts (the object returned by `load` after planAndBuild): add
   `boundaryMs: planned.boundaryMs, replan: planned.replan,` next to the existing `daysAt: planned.daysAt`.

3. replan.test.ts (jest, like app/src/runEngine.test.ts; read it for how it calls runEngine with a small synthetic
   library and a fixed nowMs/offsetMinutes/clock):
   - runEngine's result has a boundaryMs greater than its nowMs argument.
   - replan([], nowMs) gives a lineup with the same channel IDs, in the same order, as the original.
   - replan with one choice { id: <the id text of the first "on" channel>, state: "userHidden", numberOverride: null,
     optInConfirmed: false } gives a lineup where that channel's state is not "on", and the original run's lineup is
     unchanged (still "on").
   - replan with a choice giving the first "on" channel numberOverride 777 gives that channel number 777 (use
     channelNumber from "@stationbreak/core/src/engine/lineup/lineup").
   - hiddenReasons: a day list where no day is hidden gives an empty map; build one fake day object cast through
     `unknown` with channel.id.value "starter:example-one" and hidden "NoMatches" and check the map entry.
Run nothing.
