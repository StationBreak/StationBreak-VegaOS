# Parity with the Fire TV app

The Fire TV app is the reference for screens, flow, look and storage. Each row names the Fire files a Vega screen mirrors.
`scripts/parity-check.sh` checks this table against Fire main in CI. The rules and the engine are not here: they follow
`REFERENCE_COMMIT` and trail Fire on purpose until the UI is done (#94).

How to keep it:

- **Status** is `same` (compared side by side, matches), `differs`, `missing` or `unchecked`. Anything but `same` names an issue.
- **Checked at** is the Fire commit the row was last compared with. When CI says a Fire file changed after it, read the
  change, update the row (and its issue), then set Checked at to the Fire commit you compared with.
- A new Fire screen file fails CI until a row lists it.
- `~f/<feature>/` is `feature/<feature>/src/main/kotlin/tv/stationbreak/feature/<feature>/`; `~ui/` is
  `core/ui/src/main/kotlin/tv/stationbreak/core/ui/`.

| Screen | Fire files | Port files | Status | Checked at | Issue |
| --- | --- | --- | --- | --- | --- |
| Setup frame | `~f/onboarding/SetupScaffold.kt` `~f/onboarding/SetupColumn.kt` `~f/onboarding/StepHeadline.kt` `~f/onboarding/SafeArea.kt` `~f/onboarding/DialogInitialFocus.kt` | - | missing | e6c44023 | #468 |
| Launch | `~f/onboarding/launch/LaunchScreen.kt` | `app/src/App.tsx` | unchecked | e6c44023 | #468 |
| Welcome | `~f/onboarding/welcome/WelcomeScreen.kt` | - | missing | e6c44023 | #468 |
| Server | `~f/onboarding/server/ServerScreen.kt` `~f/onboarding/server/ServerPanels.kt` `~f/onboarding/server/ServerStyle.kt` `~f/onboarding/server/ProgressSpinner.kt` | `app/src/signin/SignInScreen.tsx` | differs | e6c44023 | #468 |
| Cleartext question | `~f/onboarding/server/CleartextDialog.kt` | `app/src/signin/SignInScreen.tsx` | unchecked | e6c44023 | #468 |
| Trust | `~f/onboarding/trust/TrustScreen.kt` | - | missing | e6c44023 | #468 |
| Sign in | `~f/onboarding/signin/SignInScreen.kt` `~f/onboarding/signin/SignInPanels.kt` `~f/onboarding/TvTextField.kt` | `app/src/signin/SignInScreen.tsx` | differs | e6c44023 | #468 |
| Signed in | `~f/onboarding/libraries/SignedInScreen.kt` | `app/src/libraries/SignedInScreen.tsx` | unchecked | e6c44023 | #468 |
| Libraries | `~f/onboarding/libraries/LibrariesScreen.kt` `~f/onboarding/libraries/LibrariesCue.kt` | `app/src/libraries/LibrariesScreen.tsx` | differs | e6c44023 | #469 |
| Use my collections | `~f/onboarding/libraries/CollectionsRow.kt` | - | missing | e6c44023 | #470 |
| First sync | `~f/onboarding/firstsync/FirstSyncScreen.kt` `~f/onboarding/firstsync/FirstSyncCheer.kt` | - | missing | e6c44023 | #471 |
| Theme and type | `~ui/StationBreakTheme.kt` `~ui/StationBreakTypography.kt` `~ui/BrandColors.kt` `~ui/GuideColors.kt` `~ui/GuideType.kt` | - | differs | e6c44023 | #466 |
| Stan | `~ui/stan/StanHost.kt` `~ui/stan/StanStage.kt` `~f/live/ui/StanScreen.kt` `~f/live/ui/StanAdapter.kt` | - | missing | e6c44023 | #467 |
| Guide grid | `~f/guide/ui/GuideScreen.kt` `~f/guide/ui/GuideDestination.kt` `~f/guide/ui/GuideGrid.kt` `~f/guide/ui/GuideCells.kt` `~f/guide/ui/CellLabels.kt` `~f/guide/ui/GuideBands.kt` `~f/guide/ui/GuideHours.kt` `~f/guide/ui/HoursLine.kt` `~f/guide/ui/GuideChannelLine.kt` `~f/guide/ui/ChannelBoxText.kt` `~f/guide/ui/GuideChrome.kt` `~f/guide/ui/GuideText.kt` `~f/guide/ui/ShortRuns.kt` `~f/guide/ui/GuideStationBug.kt` `~f/guide/ui/GuideTopPanel.kt` | `app/src/guide/Guide.tsx` | differs | e6c44023 | #472 |
| Guide panel and menu | `~f/guide/ui/GuideMenu.kt` `~f/guide/ui/GuidePanel.kt` `~f/guide/ui/GuidePanelTitle.kt` `~f/guide/ui/GuideChannelPanel.kt` `~f/guide/ui/PanelTagRow.kt` | `app/src/guide/Guide.tsx` | differs | e6c44023 | #472 |
| Guide hints and first visit | `~f/guide/ui/GuideFirstVisit.kt` `~f/guide/ui/HintFlow.kt` `~f/guide/ui/GuideMovedNote.kt` `~f/guide/ui/GuideUserGuide.kt` `~f/guide/ui/GuideFamilyQuestion.kt` | - | missing | e6c44023 | #472 |
| Guide settings | `~f/guide/ui/GuideSettingsSheet.kt` `~f/guide/ui/SettingsHelp.kt` `~f/guide/ui/SettingsKidsParts.kt` `~f/guide/ui/GuideThemeStore.kt` | `app/src/live/SettingsSheet.tsx` `app/src/layout/GuideThemeContext.tsx` | differs | e6c44023 | #472 |
| Kids PIN | `~f/guide/ui/GuideKidsPin.kt` `~f/guide/ui/GuideKidsPinReset.kt` | `app/src/kids/KidsPinPad.tsx` | unchecked | e6c44023 | #472 |
| Channel marks | `~ui/mark/ChannelMark.kt` | `app/src/marks/ChannelMark.tsx` | unchecked | e6c44023 | #472 |
| Channels list | `~f/channels/ui/ChannelsScreen.kt` `~f/channels/ui/ChannelsDestination.kt` `~f/channels/ui/ChannelsList.kt` `~f/channels/ui/ChannelsHeading.kt` `~f/channels/ui/ChannelsPanels.kt` `~f/channels/ui/ChannelsPalette.kt` `~f/channels/ui/ChannelsActionLines.kt` `~f/channels/ui/ChannelsAnnounce.kt` `~f/channels/ui/SpokenRow.kt` `~f/channels/ui/NeedsText.kt` `~f/channels/ui/NumberPicker.kt` | `app/src/channels/ChannelsScreen.tsx` `app/src/channels/ChannelsRoute.tsx` | differs | e6c44023 | #473 |
| Channel properties | `~f/channels/ui/ChannelPropertiesSheet.kt` `~f/channels/ui/ChannelPropertiesDestination.kt` `~f/channels/ui/ChannelPropertiesIdentity.kt` `~f/channels/ui/ChannelPropertiesRows.kt` | - | missing | e6c44023 | #487 |
| Channel builder | `~f/channels/builder/ui/BuilderSteps.kt` `~f/channels/builder/ui/NameStep.kt` `~f/channels/builder/ui/PlayStep.kt` `~f/channels/builder/ui/Pickers.kt` `~f/channels/builder/ui/EditSheet.kt` `~f/channels/builder/ui/BuilderCap.kt` `~f/channels/builder/ui/BuilderCapText.kt` `~f/channels/builder/ui/BuilderFooter.kt` `~f/channels/builder/ui/BuilderLines.kt` `~f/channels/builder/ui/BuilderMessages.kt` `~f/channels/builder/ui/BuilderText.kt` | - | missing | e6c44023 | #487 |
| Live picture | `~f/live/ui/LiveScreen.kt` `~f/live/ui/LiveDestination.kt` `~f/live/ui/VideoFrame.kt` `~f/live/ui/CaptionLayer.kt` `~f/live/ui/OffsetParts.kt` | `app/src/live/LiveScreen.tsx` | unchecked | e6c44023 | #486 |
| Live banner | `~f/live/ui/CableBanner.kt` `~f/live/ui/BannerActions.kt` `~f/live/ui/BannerTheme.kt` `~f/live/ui/NextLineLook.kt` `~f/live/ui/PictureLabelBar.kt` | `app/src/live/LiveScreen.tsx` | differs | e6c44023 | #486 |
| Slates and snow | `~f/live/ui/Slates.kt` `~f/live/ui/Snow.kt` | `app/src/live/StaticNoise.tsx` | unchecked | e6c44023 | #486 |
| Transport and tracks | `~f/live/ui/TransportStrip.kt` `~f/live/ui/TrackPicker.kt` | `app/src/live/LiveScreen.tsx` | unchecked | e6c44023 | #486 |
| Library settings | `~f/settings/ui/LibrariesSettingsScreen.kt` `~f/settings/ui/LibrariesDestination.kt` `~f/settings/ui/LibrariesSpeech.kt` | `app/src/libraries/LibrariesScreen.tsx` | unchecked | e6c44023 | #486 |
| Sign out | `~f/settings/ui/SignOutDestination.kt` | `app/src/live/SignOutQuestion.tsx` | unchecked | e6c44023 | #486 |
| Pro | `~f/settings/ui/ProDestination.kt` | - | missing | e6c44023 | #486 |
