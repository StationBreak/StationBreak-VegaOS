# Language names for the track pickers (#88)

The Audio and Subtitles pickers label a track by its language ("English", "Spanish"). `LanguageCodes.name`
(`packages/core/src/model/languageCodes.ts`) gives the English name of each of the 39 languages the app already folds
(`LanguageCodes.canonical`); any other code is shown as itself, in capitals. The names sit in the same table as the
folding, so a language cannot be folded and left unnamed (a test checks every one).

## The official option, and why it does not fit (yet)

The platform option is `Intl.DisplayNames`. It is not used because:

- **Not measured on Vega.** Hermes ships `Intl` only where it was built with it, and which locales and data a Vega
  Hermes build has is unmeasured. A missing or partial `Intl.DisplayNames` would turn into a missing label at runtime.
- **Not deterministic.** A label from ICU data depends on the device's locale and data version, so the same track could be
  worded differently on two sticks, and the tests could not pin the labels.
- **No need yet.** The app is English-only; the list of languages is the one the carry rules already use.

## When to look at it again

When the app is localised, or when `Intl.DisplayNames` has been measured on a stick (present, the languages it names, the
locale it answers in). Then `LanguageCodes.name` is the one place to replace, and the picker's labels follow.
