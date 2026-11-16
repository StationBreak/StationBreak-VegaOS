Three small fixes to app/src/channels/channelsModel.ts from its security review (issue #89). Edit ONLY
app/src/channels/channelsModel.ts and app/src/channels/channelsModel.test.ts. Keep the code style. Never log.

1. A row's `optIn` must follow the same rule as the core's consent gate (`isOptIn` in
   packages/core/src/engine/lineup/lineupEdits.ts): true only when the channel's source.kind is "starter" and the
   catalog recipe with that recipeKey has optIn true. Today it also reads the catalog for "leftovers" sources; stop that.
   Add a test: a leftovers channel is never optIn.
2. swapText(null, name) must not produce a double space: with no number it reads `${name} has that number. Swap
   numbers?`. Update the test that pins the old text.
3. Before a name reaches any copy (the row's `name`, optInText, swapText's holderName), clean it with a new exported
   function `cleanName(text: string): string`: remove C0 and C1 control characters (U+0000-U+001F, U+007F-U+009F) and
   the bidi controls U+200E, U+200F, U+202A-U+202E, U+2066-U+2069; trim; cut to at most 40 characters (cut on a code
   point boundary: use Array.from); an empty result becomes the channel id text. Apply it where row names are built.
   Tests: control and bidi characters removed, a 100-character name cut to 40, an all-control name falls back to the id.
Run nothing.
