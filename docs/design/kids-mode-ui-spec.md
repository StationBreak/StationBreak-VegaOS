# UI spec: the Kids Mode row, its cap and the PIN pad (for the UI session)

> **Names (2026-12):** the Fire app now calls Kids Mode **Family Mode**, and the caps **Tots** (channels 1 to 33), **Kids** (1 to 66) and
> **Teens** (1 to 99), where this note says Kids Mode and the caps Kids, Family and Teen (Fire at `07fbfd66`, `feature/guide` strings
> `guide_settings_kids_mode`, `guide_kids_cap_*`; `core/domain/.../lineup/NumberBand.kt`). A rename only: the numbers, the code names
> (`KidsCap` and its stored values "kids", "family", "teen") and the behaviour below are unchanged, and the screens use the new words
> (`packages/core/src/kids/familyMode.ts`). The Fire's newer rows (hours of operation, the PIN reset, the "Channels up to" row as a
> segmented line) are described in the Fire source, not here.

Docs only; no UI code. The Fire (reference) app is the design source of truth: every item here **must match the Fire
screen**, and any difference is the owner's decision, not a platform guess. Read with
[`kids-lock-pin-storage.md`](kids-lock-pin-storage.md) (where the PIN lives, the security invariants) and
`packages/core/src/kids/kidsLockState.ts` (the number rule, already in core). Tracked in #94.

Fire code, read only at `f0214bad` (`git -C ../stationbreaktv show f0214bad:<path>`), all under
`feature/guide/src/main/kotlin/tv/stationbreak/feature/guide/` unless marked:

- `ui/GuideSettings.kt` (rows, `SettingsValues`, `SettingsStep`), `ui/SettingsKidsParts.kt` (the row's words, the locked note),
  `ui/ChoiceShown.kt` (`kidsModeShown`, `kidsCapWords`), `ui/SettingsChoiceStep.kt` (`kidsChanged`: Left and Right)
- `ui/KidsPin.kt` (the pad's state, keys and steps), `ui/GuideKidsPin.kt` (how it is drawn), `PinSubmit.kt`
- `res/values/strings.xml` (every word below), and `docs/guide/mature-content.md` ("Kids Mode and its PIN", what the viewer is told)

## 1. What core exposes (and will expose)

| Need | Core | State |
| --- | --- | --- |
| Which numbers show | `kidsLockAllows(state, number, floor)` (the floor comes from `ChannelFloors.of` for the channel the number maps to; a number that maps to no channel is denied; `NO_FLOOR` only for a bare number with no channel to ask; `offAir` allows no channel at all), `KidsLockState {enabled, cap, pinSet, offAir?}`, `readKidsCap`, `KIDS_CAPS` (kids 33, family 66, teen 99) | **in core** (#239) |
| The lock's state and each change | `KidsLock.state` | not built; an **unknown** state until the stored lock is read (security invariant 4a.1) |
| PIN calls | `setPin`, `changePin`, `enable`, `disable(pin)`, `verify(pin)`, `setCap(cap, pin?)` and their results `Ok`, `Wrong(triesLeft)`, `LockedOut(remainingMillis)`, `NoPin`, `Invalid`, `AlreadySet`, `Unavailable` | not built; see the storage note |

The UI never decides visibility itself: the guide, the tuner and the flip keys go through `kidsLockAllows` (invariant 4a.6).
The UI never keeps a PIN beyond the entry, never logs one, never shows a digit.

## 2. The Settings row (Fire: `GuideSettings.kt`, `SettingsKidsParts.kt`, `ChoiceShown.kt`)

- **Kids Mode** is an action row in its own group ("Kids Mode"). Its value on the right is **On · up to Family** /
  **Off · Kids** (the cap's word after a middle dot), or **…** until the stored lock has been read. A screen reader says it
  without the dot: "On, up to Family", "Off, cap Kids". Strings: `guide_kids_on_cap`, `guide_kids_off_cap`,
  `guide_kids_on_cap_spoken`, `guide_kids_off_cap_spoken`, `guide_kids_unknown`, caps `Kids` / `Family` / `Teen`.
- **OK on the row** (the hint row says what it does: "Set a PIN", "Turn on", "Turn off"):
  no PIN set -> the pad asks for a first PIN (and turns Kids Mode on with it); a PIN set and the lock off -> turns it on at
  once, no PIN; the lock on -> the pad asks for the PIN to turn it off.
- **Left / Right on the row** move the cap, Kids -> Family -> Teen, **no wrap**, nothing at the ends. Until the lock has
  been read the control does nothing. While the lock is **off** the cap changes at once, with no PIN; while it is **on**
  the PIN pad opens for the current PIN first (`kidsChanged`), titled "Change the Kids Mode cap".
- **Change PIN** is a second row, shown **only with a PIN set and the lock off**.
- **Rows Kids Mode switches off** while it is on: Libraries, Sync now, Sign out (`KIDS_LOCKED_ROWS`), plus the menu's About
  and Channels rows. Each shows one caption line under it, "Turn off Kids Mode first", and the sheet's root says it for the
  focused row. No row is added or removed by the cap: the sheet's fit does not change.

## 3. The PIN pad (Fire: `KidsPin.kt`, `GuideKidsPin.kt`)

A left sheet over Settings (the sign-out question's place), not a dialog: title, what it asks for now, four dots, the
last answer, the pad, the hint row (Type, Cancel). Focus is part of the pad's state, not the platform's focus search.

- **Jobs and titles:** Set a PIN, Turn off Kids Mode, Change PIN, Change the Kids Mode cap.
- **Steps and prompts:** the current PIN ("Enter your PIN"), a new one ("Choose a 4-digit PIN"), the new one again ("Enter it
  again to confirm"). A first PIN starts at the new step. A mismatch says "The PINs did not match. Try again." and starts
  the new PIN over.
- **Dots:** one per digit of four, filled once typed, never the digit. The sheet's spoken text is the prompt (while no digit is
  typed), the key under the D-pad, and "N of 4 digits", never which digits.
- **The pad:** two rows of five digits (1 2 3 4 5 / 6 7 8 9 0) and Delete across the foot. D-pad moves the focus (edges stay,
  Up from Delete goes to the middle of the row above), OK types the key under it, a hardware number key types its digit,
  Delete or Backspace takes one back, **Back cancels at any time** (also while an answer is awaited) and returns to the
  sheet on its row. The last digit of a step finishes it; no OK is needed.
- **While an answer is awaited** (busy) or while the lock refuses PINs, no digit is taken.
- **Answers (the notice line, a live region of its own, so a wrong PIN is said once):**
  "Wrong PIN. 3 tries left." (plurals); "Too many wrong PINs. Try again in 2 minutes." (minutes, plurals; no digit taken
  until the lockout passes, then the notice clears); "Could not check the PIN. Try again." for `Unavailable`. An `Ok` closes
  the pad and the lock's own state shows the result. After any answer that is not `Ok` the digits clear and the step repeats
  (a change starts again at the current PIN, a new PIN at the new step).
- **Result handling:** every `PinResult` is handled by an exhaustive switch; `Unavailable` is never shown as success
  (invariant 4a.4).

## 4. What core still lacks for this screen

- The lock itself (the calls above) and its unknown-until-read state: the UI needs a state with a third case, not a boolean.
- A way to be told when a lockout ends (the Fire's `pinUnlocked` is driven by the screen from `remainingMillis`); core exposes
  the remaining time in the result, and the UI schedules its own tick.
- Where the PIN pad keys come from on Vega: the key names the guide already maps (`liveKeys.ts`, the guide's own key map);
  number keys on a Vega remote are **not checked** and need a device check (a pad that works with the D-pad alone is the
  floor, as on the Fire).
- The words: the Fire's English strings above are the spec; localisation is not decided.

## 5. Not decided here (the owner's)

Two Fire behaviours newer than this spec's reference pin, each a decision for Phil and **not** part of this screen until he
answers (the details and what blocks each on Vega are in `kids-lock-pin-storage.md`, section 10, items 5 and 6):

- **Forgot PIN?** (Fire `1cc976b8`, #1061, `GuideKidsPinReset.kt`): the PIN pad shows **Forgot PIN?** under Delete while it
  asks for the current PIN; it opens a sheet with a Quick Connect code for an administrator to approve, says how the request
  ended and asks for a new code after a failure; Back stops the request. Blocked on the #46 release flag (OFF) and the stick's
  Quick Connect state.
- **The idle fallback** (Fire `85d18d87`, #1060): no screen of its own; Kids Mode turns itself on after 2 hours with no key
  (the guide's Settings row would simply show it on). The UI needs only to react to the lock's state change.

Anything that differs from the Fire: the pad's look and size, where the notice sits, the fit of the sheet on Vega's safe
area, and whether the number keys are offered. The Vega look is the Fire look.
