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

## What Vega does (#468)

The steps are Fire's, in Fire's order (`app/src/setup/SetupFlow.tsx`, the Fire app's `AppNavHost`): Welcome ("Get started"), the server
step ("Step 1 of 3": address, Test, "Found {name}", Continue), then sign-in ("Step 2 of 3": "Sign in to {name}", Username, Password with
Show, Sign in, Quick Connect). The step markers show only in a flow that began at Welcome; Libraries is step 3 (#469). The words are Fire's
`strings.xml`, verbatim (`setup/setupText.ts`, `setup/errorCopy.ts`).

The server step's Continue stores the address, as Fire's does, and drops a stored session for another server.

Where a step opens: Welcome when no server address is stored (Back leaves the app); with a stored server, launch asks it once ("Checking
your server…", Fire's `LaunchRouter.signIn`) and opens sign-in for it, or "Can't connect to your server" when it cannot be asked (Retry,
focused, asks again; Change server opens the server step with the stored address; Back leaves the app), or the server step with the
cleartext dialog again for a stored http address; after a sign-out, or Change server, the server step with the stored address; Switch
user goes to sign-in for the stored server.

Focus: the server step opens on the field, then follows the phase (Cancel while testing, Continue when found, the error's first step on an
error, Test after Cancel or the dialog's Cancel, the field after Edit address). The cleartext dialog is "Connect without encryption?" with
Cancel first and focused, then "Connect anyway"; Back is Cancel. Sign-in opens on Username; a refused password (401 or 403), a timeout, an
unreachable network, a server error or an unknown one puts the focus on the password, anything about the address on Edit address (a Quick
Connect the server fails too); typing clears the message. Vega shows that message, a Quick Connect's end and why a session ended above the fields, in the help's place
(Fire: below the buttons), so they are on screen. Back is the server step, or stops a Quick Connect that is waiting (its panel has
Cancel focused).

Progress: the Fire spinner (`ProgressSpinner.kt`: 28 dp, 4 dp round arc of 270 degrees in the text colour, 1100 ms a turn, still under reduced
motion) is `app/src/setup/ProgressSpinner.tsx`, beside "Checking your server…", "Testing…" and "Signing in…" (both after 400 ms), "Loading your
libraries…", "Signing out…" and Quick Connect's "Waiting for approval…". A Quick Connect that ends on a server error shows Fire's error table
(message and details line), as the password path does; the one change is the plain-http "turned off" line above.

| Item                       | Fire                                                | Vega                                                                                                                             |
| -------------------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Trust screen (fingerprint) | self-signed or changed certificate: "Trust this..." | **None.** See below. With `https://`, a certificate failure is the error panel with Edit address only; a bare address may offer unencrypted http (see below) |
| Test                       | `discover`                                          | `SessionService.probe` (`discover`, nothing stored); sign-in probes the typed text again and checks the yes against it           |
| Plain http                 | dialog, then the yes is carried to sign-in          | same: the dialog's yes is `CleartextPending`, sent with the sign-in and Quick Connect, and bound to that address                 |
| "Sign in not kept" line    | none                                                | kept from #450: shown under "Not encrypted (http)" when the session store would refuse that address                              |
| Error details line         | message, then details and the cause's class name    | message and details; the cause words of the Vega client ("dns", "other") say nothing more, so they are not shown                 |
| Dozing Stan                | asleep after a minute with no key                   | same (`stan/useDoze.ts`) |
| Remote-app tip             | amazon flavour: "type with your phone"              | not shown: Vega has no phone keyboard                                                                                            |
| Launch check failing       | "Can’t connect to your server" screen               | the same screen (`setup/LaunchScreens.tsx`): Fire's error and details line, Retry, Change server |
| Buttons on sign-in         | Sign in and Quick Connect in a row                  | one above the other (the D-pad's nearest-control rule skipped Sign in in a row on a stick; device check)                         |

### Why there is no trust screen

Fire pins the server's SPKI after the viewer compares its SHA-256. Vega cannot: the client's `trust` needs a TLS layer to pin with
(`JellyfinMediaServer.trust` returns `Unknown` without one), the stick's transport reports a certificate problem as a bare word with no
certificate and no code (`errorMapper.ts`: `certificate: null`; `known-limitations.md`), and so there is no fingerprint to show and nothing to store.
A screen that offered "Trust this certificate" would trust nothing, so none is built. With an `https://` address a certificate failure is a
dead end with Edit address, as on Fire for a certificate that cannot be pinned. A bare address can't tell it from any other failure and
may offer unencrypted http (`known-limitations.md`, #270); Fire does not fall back on a certificate failure. Look again when the transport can pin and can hand the certificate over.

## Together with persistent login (#273)

Sign-in opens after a launch with the last server's address in the field and, after a refused session, one line why (Fire's
`error_session_expired_message` and `error_server_mismatch_message`). Change server on the "Can't connect to your server" screen
opens the server step with the address still filled in (as Fire does).

## Quick Connect over plain http (security review of #276)

- Before the viewer's yes only the credential-free probe goes out: the server step's Test sends no `QuickConnect/Enabled`, no `Initiate`
  (tested, over a transport that records every request).
- The yes is the cleartext dialog's "Connect anyway" (Cancel has the focus, so a held key lands on the safe answer). It is the server
  step's state, handed to sign-in with the typed address text, and goes with a password sign-in and with Quick Connect alike. It is for
  one exact address, the http-fallback flag included (`serverAddressesEqual` in the service, and again in the core gate's
  `acknowledgementMatches`); a different resolved address asks again and the sign-in says so, with Edit address. Editing the address
  forgets it.
- The 750 ms press window of the old relabelled button (#276) went with that button; `input/quietGate.ts` stays for the sign-out question.
- A cancelled run cannot touch the run that replaced it: its late views are dropped, and `cancel()` stops it polling.
- Where the client allows no password sign-in for the address there is no typed form: no keyboard submit, no button.
- "Turned off" text: Fire's, which points to username and password, only over https and when a typed sign-in is offered; otherwise, and
  always over plain http (an unauthenticated answer must not steer the viewer to a password form), "Quick Connect is turned off on this
  server."
