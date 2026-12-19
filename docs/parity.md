# Parity with the Fire TV app

The Fire TV app is the reference for screens, flow, look and storage. Each row names the Fire files a Vega screen mirrors.
`scripts/parity-check.sh` checks this table against Fire v1.0.0 (commit 2bb2001, a fixed point; later Fire changes are not
parity) in CI. The rules and the engine are not here: they follow
`REFERENCE_COMMIT` and trail Fire on purpose until the UI is done (#94).

How to keep it:

- **Status** is `same` (compared side by side, matches), `differs`, `missing` or `unchecked`. Anything but `same` names an issue.
- **Checked at** is the Fire commit the row was last compared with. When CI says a Fire file changed after it, read the
  change, update the row (and its issue), then set Checked at to the Fire commit you compared with (never past v1.0.0).
- A new Fire screen file fails CI until a row lists it.
- `~f/<feature>/` is `feature/<feature>/src/main/kotlin/tv/stationbreak/feature/<feature>/`; `~ui/` is
  `core/ui/src/main/kotlin/tv/stationbreak/core/ui/`.

Known non-fits: the remote's Guide key goes to Amazon's guide and never reaches the app (`docs/spikes/vega-guide-key.md`, #520).

Stan differs (#486). Done: the opening (screens beneath hear no key or Back while it shows, `stan/openingGate.ts`; launch plays it once per start, over the app, as Fire's `AppNavGraph` does; Dark ground, ready after 2.6 s of it or a key, a 300 ms dissolve, a still second with reduced motion). The Paper ground is not in Fire's app either: no screen draws `StanPalette.Paper` (live TV, the cards, setup and the opening are all Dark), so the cards' and the opening's Stan are Dark here whatever the appearance (`Stan`'s `ground`); `StanHost` and the setup screens still follow the appearance, as the Vega setup screens do (#474). The first sync's cheer is held over live TV (`firstsync/CheerCover.tsx`, Fire's `CheerCover`/`SetupHandOver`): it lifts when live TV stops standing by, on a key or Back (which go no further), or after 5 s, with no fade, as Fire's; Stan holds the reduced-motion frame, not the exact one the cheer last drew (Fire's `recorder`). Not done: the opening's hand-over shows no stand-by card between, here live TV's card can. Approximations: the legs grow by a stretch about the hip and the wave turns the arm about the shoulder (Fire redraws both each frame); the opening's title is placed by an estimated ascent; the opening's frame clock is its own loop, not shared with the title's.

Sign out differs (#486): the panel is the settings sheet's, and the question, note and answer are announced on open as Fire's root reads them. Still open: "server couldn't be told" shows on the sign-in screen, not as a step in the question (the session is dropped and the live screen left before the server answers). The hint row is Fire's key caps (`layout/KeyHintRow.tsx`; the settings sheet, this question and the Family Mode PIN pad use it; the guide and channels still draw text hints).

| Screen | Fire files | Port files | Status | Checked at | Issue |
| --- | --- | --- | --- | --- | --- |
| Setup frame | `~f/onboarding/SetupScaffold.kt` `~f/onboarding/SetupColumn.kt` `~f/onboarding/StepHeadline.kt` `~f/onboarding/SafeArea.kt` `~f/onboarding/DialogInitialFocus.kt` | `app/src/setup/SetupFrame.tsx` | differs | 2bb2001c | #474 |
| Launch | `~f/onboarding/launch/LaunchScreen.kt` | `app/src/App.tsx` `app/src/setup/LaunchScreens.tsx` | differs | 2bb2001c | #468 |
| Welcome | `~f/onboarding/welcome/WelcomeScreen.kt` | `app/src/setup/WelcomeScreen.tsx` | same | 2bb2001c | - |
| Server | `~f/onboarding/server/ServerScreen.kt` `~f/onboarding/server/ServerPanels.kt` `~f/onboarding/server/ServerStyle.kt` `~f/onboarding/server/ProgressSpinner.kt` | `app/src/setup/ServerScreen.tsx` | differs | 2bb2001c | #474 |
| Cleartext question | `~f/onboarding/server/CleartextDialog.kt` | `app/src/setup/CleartextDialog.tsx` | differs | 2bb2001c | #474 |
| Trust | `~f/onboarding/trust/TrustScreen.kt` | - | missing | 704571c6 | #468 |
| Sign in | `~f/onboarding/signin/SignInScreen.kt` `~f/onboarding/signin/SignInPanels.kt` `~f/onboarding/TvTextField.kt` | `app/src/signin/SignInScreen.tsx` | differs | 2bb2001c | #474 |
| Signed in | `~f/onboarding/libraries/SignedInScreen.kt` | `app/src/libraries/SignedInScreen.tsx` | differs | 2bb2001c | #474 |
| Libraries | `~f/onboarding/libraries/LibrariesScreen.kt` `~f/onboarding/libraries/LibrariesCue.kt` | `app/src/libraries/LibrariesScreen.tsx` | differs | 2bb2001c | #474 |
| Use my collections | `~f/onboarding/libraries/CollectionsRow.kt` | `app/src/libraries/CollectionsRow.tsx` | same | 2bb2001c | - |
| First sync | `~f/onboarding/firstsync/FirstSyncScreen.kt` `~f/onboarding/firstsync/FirstSyncCheer.kt` | `app/src/firstsync/FirstSyncScreen.tsx` `app/src/firstsync/CheerCover.tsx` | differs | 2bb2001c | #474 |
| Theme and type | `~ui/StationBreakTheme.kt` `~ui/StationBreakTypography.kt` `~ui/BrandColors.kt` `~ui/GuideColors.kt` `~ui/GuideType.kt` | `app/src/layout/typography.ts` `app/src/layout/Text.tsx` | unchecked | 704571c6 | #474 |
| Stan | `~ui/stan/StanHost.kt` `~ui/stan/StanStage.kt` `~ui/stan/StanScenes.kt` `~ui/stan/StanMoods.kt` `~ui/stan/StanPoses.kt` `~ui/stan/StanTime.kt` `~ui/stan/StanOpening.kt` `~ui/stan/StanOpeningTiming.kt` `~f/live/ui/StanScreen.kt` `~f/live/ui/StanAdapter.kt` | `app/src/stan/OpeningHost.tsx` `app/src/stan/StanOpening.tsx` `app/src/stan/stanOpening.ts` `app/src/stan/StanHost.tsx` `app/src/stan/Stan.tsx` `app/src/stan/stanArt.ts` `app/src/stan/stanActs.ts` `app/src/stan/StanScene.tsx` `app/src/stan/SleepZs.tsx` `app/src/stan/Ground.tsx` `app/src/stan/groundDots.ts` `app/src/stan/stanMotion.ts` `app/src/stan/useLoop.ts` | differs | 2bb2001c | #486 |
| Guide grid | `~f/guide/ui/GuideScreen.kt` `~f/guide/ui/GuideDestination.kt` `~f/guide/ui/GuideGrid.kt` `~f/guide/ui/GuideCells.kt` `~f/guide/ui/CellLabels.kt` `~f/guide/ui/GuideBands.kt` `~f/guide/ui/GuideHours.kt` `~f/guide/ui/HoursLine.kt` `~f/guide/ui/GuideChannelLine.kt` `~f/guide/ui/ChannelBoxText.kt` `~f/guide/ui/GuideChrome.kt` `~f/guide/ui/GuideText.kt` `~f/guide/ui/ShortRuns.kt` `~f/guide/ui/GuideStationBug.kt` `~f/guide/ui/GuideTopPanel.kt` | `app/src/guide/Guide.tsx` | differs | 2bb2001c | #472 |
| Guide panel and menu | `~f/guide/ui/GuideMenu.kt` `~f/guide/ui/GuidePanel.kt` `~f/guide/ui/GuidePanelTitle.kt` `~f/guide/ui/GuideChannelPanel.kt` `~f/guide/ui/PanelTagRow.kt` | `app/src/guide/Guide.tsx` | differs | 704571c6 | #472 |
| Guide hints and first visit | `~f/guide/ui/GuideFirstVisit.kt` `~f/guide/ui/HintFlow.kt` `~f/guide/ui/GuideMovedNote.kt` `~f/guide/ui/GuideUserGuide.kt` | `app/src/guide/guideNav.ts` `app/src/layout/KeyHintRow.tsx` | differs | 2bb2001c | #472 |
| Guide settings | `~f/guide/ui/GuideSettingsSheet.kt` `~f/guide/ui/SettingsHelp.kt` `~f/guide/ui/SettingsKidsParts.kt` `~f/guide/ui/GuideThemeStore.kt` | `app/src/live/SettingsSheet.tsx` `app/src/layout/GuideThemeContext.tsx` | differs | 2bb2001c | #472 |
| Kids PIN | `~f/guide/ui/GuideKidsPin.kt` `~f/guide/ui/GuideKidsPinReset.kt` | `app/src/kids/KidsPinPad.tsx` | unchecked | 2bb2001c | #472 |
| Channel marks | `~ui/mark/ChannelMark.kt` | `app/src/marks/ChannelMark.tsx` | unchecked | 704571c6 | #472 |
| Channels list | `~f/channels/ui/ChannelsScreen.kt` `~f/channels/ui/ChannelsDestination.kt` `~f/channels/ui/ChannelsList.kt` `~f/channels/ui/ChannelsHeading.kt` `~f/channels/ui/ChannelsPanels.kt` `~f/channels/ui/ChannelsPalette.kt` `~f/channels/ui/ChannelsActionLines.kt` `~f/channels/ui/ChannelsAnnounce.kt` `~f/channels/ui/SpokenRow.kt` `~f/channels/ui/NeedsText.kt` `~f/channels/ui/NumberPicker.kt` | `app/src/channels/ChannelsScreen.tsx` `app/src/channels/ChannelsRoute.tsx` | differs | 2bb2001c | #473 |
| Channel properties | `~f/channels/ui/ChannelPropertiesSheet.kt` `~f/channels/ui/ChannelPropertiesDestination.kt` `~f/channels/ui/ChannelPropertiesIdentity.kt` `~f/channels/ui/ChannelPropertiesRows.kt` | `app/src/guide/Guide.tsx` | differs | 2bb2001c | #487 #504 |
| Channel builder | `~f/channels/builder/ui/BuilderSteps.kt` `~f/channels/builder/ui/NameStep.kt` `~f/channels/builder/ui/PlayStep.kt` `~f/channels/builder/ui/Pickers.kt` `~f/channels/builder/ui/EditSheet.kt` `~f/channels/builder/ui/BuilderCap.kt` `~f/channels/builder/ui/BuilderCapText.kt` `~f/channels/builder/ui/BuilderFooter.kt` `~f/channels/builder/ui/BuilderLines.kt` `~f/channels/builder/ui/BuilderMessages.kt` `~f/channels/builder/ui/BuilderText.kt` | - | missing | 704571c6 | #487 |
| Live picture | `~f/live/ui/LiveScreen.kt` `~f/live/ui/LiveDestination.kt` `~f/live/ui/VideoFrame.kt` `~f/live/ui/CaptionLayer.kt` `~f/live/ui/OffsetParts.kt` | `app/src/live/LiveScreen.tsx` `app/src/live/transport/liveTransport.ts` | differs | 2bb2001c | #486 |
| Live banner | `~f/live/ui/CableBanner.kt` `~f/live/ui/BannerActions.kt` `~f/live/ui/BannerTheme.kt` `~f/live/ui/NextLineLook.kt` `~f/live/ui/PictureLabelBar.kt` | `app/src/live/TuneBanner.tsx` `app/src/live/LiveScreen.tsx` | differs | 2bb2001c | #486 |
| Slates and snow | `~f/live/ui/Slates.kt` `~f/live/ui/Snow.kt` `~f/live/ui/StanSpecs.kt` | `app/src/live/StaticNoise.tsx` `app/src/live/StationCard.tsx` `app/src/live/stationCards.ts` `app/src/live/LiveScreen.tsx` | differs | 2bb2001c | #486 |
| Transport and tracks | `~f/live/ui/TransportStrip.kt` `~f/live/ui/TrackPicker.kt` `~f/live/ui/StreamLabels.kt` | `app/src/live/LiveScreen.tsx` `app/src/live/actionsRow.ts` `app/src/live/TrackPickerSheet.tsx` `packages/core/src/tracks/trackPickers.ts` `packages/core/src/tracks/trackLabels.ts` | differs | 2bb2001c | #486 |
| Library settings | `~f/settings/ui/LibrariesSettingsScreen.kt` `~f/settings/ui/LibrariesDestination.kt` `~f/settings/ui/LibrariesSpeech.kt` | `app/src/libraries/LibrariesPanel.tsx` `app/src/libraries/libraryChoices.ts` `app/src/libraries/libraryRows.ts` | differs | 2bb2001c | #486 |
| Sign out | `~f/settings/ui/SignOutDestination.kt` | `app/src/live/SignOutQuestion.tsx` | differs | 2bb2001c | #486 |
| Pro | `~f/settings/ui/ProDestination.kt` | - | missing | 704571c6 | #486 |
