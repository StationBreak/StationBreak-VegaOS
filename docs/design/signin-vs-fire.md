# Sign-in on Vega compared with the Fire app (#76)

The Fire app is the source of truth. Read only, at the pinned reference `94c4c413`
(`git -C ../stationbreaktv show 94c4c413:<path>`), under `feature/onboarding/src/main/`:

- `kotlin/tv/stationbreak/feature/onboarding/server/ServerScreen.kt`, `ServerViewModel.kt`, `CleartextDialog.kt`
  (the address screen)
- `kotlin/tv/stationbreak/feature/onboarding/signin/SignInScreen.kt`, `SignInPanels.kt`, `SignInViewModel.kt`,
  `SignInCopy.kt` (the sign-in screen and Quick Connect)
- `res/values/strings.xml` (every word below)

## How the Fire app does it

1. **The server address is typed first, on its own screen** ("Connect to your Jellyfin server", field "Server address", hint
   "For example, 192.168.1.20:8096 or media.example.com", a tip that the TV's remote app can type for you, then Test, then
   "Found {name}" and Continue). A plain-http address asks first, in a dialog ("Connect without encryption?", Cancel
   default, "Connect anyway"). So **yes, the address still has to be typed on Fire**, and there is no discovery.
2. **The sign-in screen** ("Sign in to {server}") asks for Username and Password (with a Show toggle), and has two buttons in
   this order: **Sign in** (emphasis), then **Quick Connect**. Quick Connect is a SECOND button beside Sign in, not the
   primary path. A connection accepted without encryption shows a "Not encrypted" notice on this screen.
3. **Quick Connect** ("Sign in with Quick Connect"): "Getting a code…", the code in large type, "On another device signed in
   to this server, open Quick Connect in its settings and enter this code.", "Waiting for approval…", Cancel (Back also
   cancels). Outcomes return to the form: expired ("The code ran out of time before it was approved. Choose Quick Connect
   to get a new one."), declined ("The sign-in was declined on the other device. Choose Quick Connect to get a new
   code."), off on the server ("Quick Connect is turned off on this server. Sign in with your username and password
   instead.").

## What Vega does (this change)

Phil decided Quick Connect is the PRIMARY path here and typed entry the fallback, when the stick showed no on-screen keyboard
(the cause was a missing `com.amazon.inputmethod.service` in `manifest.toml`, since added).
**That is a deliberate difference from Fire**, which puts Sign in first: the order of the two ways in is reversed, and the
username and password fields are folded away until "Use username and password" is chosen. Everything else follows Fire:

| Item                          | Fire                                                       | Vega                                                                                                             |
| ----------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Address first                 | separate server screen, Test then Continue                 | still one field on the same screen, typed first (no separate Test step)                                          |
| Quick Connect labels and copy | as above                                                   | same words (code line, "Getting a code…", "Waiting for approval…", "Cancel", expired, declined, off)             |
| Field labels                  | Username, Password, hints "Your username", "Your password" | same                                                                                                             |
| Address hint                  | "For example, 192.168.1.20:8096 or media.example.com"      | same                                                                                                             |
| Typed form                    | shown, Sign in first                                       | folded away; opens when asked, when Quick Connect is not offered for the address, or when the server has it off  |
| Plain http                    | dialog before Continue                                     | a notice naming the address, and the Sign in / Quick Connect button becomes "... without encryption" (no dialog) |

Not built, for the UI sessions: the Show/Hide password toggle, Back cancelling Quick Connect, the "Test / Found {name} /
Continue" address step, the cleartext dialog, the remote-app tip, the large-type code, step headings, and all styling.

## Together with persistent login (#273)

Sign-in opens after a launch with the last server's address in the field and, after a refused session, one line why (Fire's
`error_session_expired_message` and `error_server_mismatch_message`). Change server on the "Can't connect to your server" screen
opens the same screen with the address still filled in (as Fire does). Quick Connect stays the first way in on all of these.

**Calls made (reversible):** Quick Connect first is a deliberate difference from Fire, which shows Username and Password
first and Quick Connect second, decided by Phil when the stick showed no on-screen keyboard (that was the missing input method service, since fixed). The revert is the conditional
`passwordFormShown` in `app/src/signin/attempt.ts` (make it return `input.passwordAvailable`, so the form is shown at once) plus
moving the Sign in button above Quick Connect in `SignInScreen.tsx` (one block).

## Quick Connect over plain http (security review of #276)

- Before the viewer's yes only the credential-free probe goes out: no `QuickConnect/Enabled`, no `Initiate` (tested, over a
  transport that records every request).
- The question's button is the same button, relabelled. The guard stops a double tap and a key's auto-repeat from sending the yes
  (it does NOT mean the notice was read): a press needs 750 ms of quiet after the question has appeared on screen, and every
  ignored press restarts that window. The same for "Sign in without encryption". The window is measured on `performance.now()`
  where the platform has it (not measured on a Vega stick; the fallback is the wall clock, where a backwards jump is read as
  "armed again", never as open). The notice is an assertive live region (`aria-live="assertive"`; whether the stick's screen
  reader honours it is not measured).
- The yes is the screen's state, for one run: a run that used it ends, and the next press carries none. It is for one exact
  address, the http-fallback flag included (`serverAddressesEqual` in the service, and again in the core gate's
  `acknowledgementMatches`).
- A "Quick Connect is turned off" answer over http opens the typed form, and the typed sign-in asks for its own yes: the earlier
  yes was for Quick Connect (tested: no `AuthenticateByName` is sent).
- A cancelled run cannot touch the run that replaced it: its late views are dropped, and `cancel()` stops it polling.
- Nothing signs in with the typed form while it is hidden: no keyboard submit, no button, and `submit()` returns at once.
- "Turned off" text: Fire's, which points to username and password, only over https and when a typed sign-in is offered;
  otherwise, and always over plain http (an unauthenticated answer must not steer the viewer to a password form), "Quick
  Connect is turned off on this server."
