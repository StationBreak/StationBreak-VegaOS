# Bundled fonts

Byte-identical copies of the Fire TV app's fonts (`core/ui/src/main/res/font` and `core/ui/FONTS.md` in stationbreaktv,
whose hashes are in its `fonts.sha256`). Files are renamed to the font family name, which `@amazon-devices/expo-font` asks for.
`fonts.sha256` here (sha256sum format) is checked by `src/layout/fonts.test.ts`.

| File                                                           | Fire file                 | Use                                                                  |
| -------------------------------------------------------------- | ------------------------- | -------------------------------------------------------------------- |
| `Manrope-{Regular,Medium,SemiBold,Bold}.ttf`                   | `manrope_*.ttf`           | UI and guide face; tabular figures from its `tnum` feature           |
| `SpaceMono-Bold.ttf`                                           | `space_mono_bold.ttf`     | Teletype (band flags). Loaded; no Vega screen uses it yet            |
| `Ranchers-Regular.ttf`                                         | `ranchers_regular.ttf`    | Brand face ("Station Break" bug). Loaded; no Vega screen uses it yet |
| `Jost-{Regular,Medium,SemiBold,Bold,ExtraBold}.ttf`            | `jost_*.ttf`              | The set's titles and numbers (`setType.ts`). Not loaded yet          |
| `PlusJakartaSans-{Regular,Medium,SemiBold,Bold,ExtraBold}.ttf` | `plus_jakarta_sans_*.ttf` | The set's UI text. Not loaded yet                                    |

Sources, licence (SIL OFL 1.1, texts in `licenses/`) and the pinned upstream commits are in Fire's `core/ui/FONTS.md`.
Fonts load only from the app bundle, never from the network.
