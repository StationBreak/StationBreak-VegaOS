# Custom channels and the stored lineup: the three findings from #222

All three are settled (#748), and the app may create custom channels (#90).

**(a) A stuck old kid custom, and (b) a moved custom keeping a hidden default at 34 to 99.** Both need a kid custom channel made
before catalog 8. This app never made one: it first stored a lineup at catalog 32, and a first plan takes the current catalog
(`catalogRenumbering.test.ts`). A kid starter whose recipe left the catalog is still a kid channel by its ID
(`kidStatus.test.ts`, `retiredKidHold.test.ts`). If the app ever imports lineups from elsewhere, look at both again.

**(c) `isPgCapped` over-capping custom channels at 34 to 99.** Resolved: `ChannelCeilings` matches Fire v1.0.0 and caps a
viewer's own channel only in the Kids band (`channelCeilings.test.ts`).

The app's storage is pinned by `app/src/storagePins.test.ts`.
