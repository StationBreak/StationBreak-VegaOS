Create the Vega Channels screen's view (issue #89, part 3b-3): a React Native component that draws the existing pure
model app/src/channels/channelsModel.ts and feeds it the remote's keys. Create ONLY one new file:
app/src/channels/ChannelsScreen.tsx. Do not edit any other file. Keep the code style (TypeScript strict, no any,
2 spaces, double quotes, trailing commas, plain-English comments, the SPDX header line
`// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore` first). Never log anything.

Read app/src/channels/channelsModel.ts for every name used below, and app/src/guide/Guide.tsx for how a full-screen TV
view here handles keys (useTVEventHandler from "@amazon-devices/react-native-kepler", only presses: eventKeyAction !== 1,
and Back through BackHandler "hardwareBackPress" returning true) and for its colours, its `s()` scale helper and styles.

Props:
  export interface ChannelsScreenProps {
    readonly ctx: ChannelsContext;
    readonly choices: ViewerChoices;          // from "./viewerChoices"
    readonly onSave: (choices: ViewerChoices) => void;
    readonly onReset: () => void;
    readonly onWatch: (channelId: string) => void;
    readonly onClose: () => void;
  }
  export function ChannelsScreen(props: ChannelsScreenProps): React.JSX.Element

Behaviour:
- State: `const [screen, setScreen] = useState(() => openChannels(props.ctx, props.choices))`, plus a ref holding the
  latest screen so the key handler never reads a stale one.
- Keys: map eventType "up"/"down"/"left"/"right" to the same ChannelKey, "select" to "OK"; Back (hardwareBackPress) is
  "back". For each press: `const out = channelsKey(latest, key, props.ctx)`; store out.screen; then carry out
  out.effects in order: save -> onSave(choices), reset -> onReset(), watch -> onWatch(channelId), close -> onClose().
- Draw (dark full screen, like the guide's scrim colours):
  - Title "Channels" at the top.
  - The rows of screen.rows, grouped: before the first row of each group draw groupTitle(row.group). Each row shows
    its number (or "—" when null), its name and rowStatus(row) dimmed. The row whose id equals screen.focus is
    highlighted with the guide's focus colour. Use a ScrollView or FlatList that keeps the focused row visible
    (a FlatList with scrollToIndex on focus change, viewPosition 0.5, wrapped in try/catch, is fine).
  - After the rows, a "Reset channels" row, highlighted when screen.focus === "reset".
  - screen.message, when not empty, as a line under the list.
  - When screen.panel is not null, a centred panel over the list:
      actions: a column of panelChoices(screen) labels via choiceText, the one at index screen.choice highlighted;
      confirmOptIn: optInText(<the row's name>) then two choices: confirmText(panel) and choiceText("cancel");
      swap: swapText(panel.number, panel.holderName) then confirmText(panel) and choiceText("cancel");
      number: rangeText() and the three digits of screen.picker (the digit at picker.at highlighted).
    For confirmOptIn and swap, highlight the choice at index screen.choice. Find a row by id with
    screen.rows[screen.rowIndex.get(id) ?? -1].
  - When screen.confirmingReset, the same centred panel with resetText() and the choices confirmText(null) and
    choiceText("cancel"), index screen.choice highlighted.
- Every text from a row name: numberOfLines={1}.
Run nothing.
