# The first-sync screen on Vega compared with the Fire app (#471)

The Fire app is the source of truth: `feature/onboarding/.../firstsync/` (`FirstSyncScreen.kt`, `FirstSyncPhase.kt`, `FirstSyncCue.kt`,
`FirstSyncCheer.kt`) and `strings.xml` (`first_sync_*`, `stan_first_sync_*`).

## What Vega does

`app/src/firstsync/`. A server library read for the first time (a load with no lineup playing behind it; not a rebuild after a change of
libraries, and not the demo data) shows the first-sync screen in place of the plain "Loading..." line, driven by the real load's
`LoadProgress` (counts only):

| Load progress                        | Fire phase        | Headline and lines                                                                                                         | Stan                              |
| ------------------------------------ | ----------------- | -------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| none yet, or no item in              | Starting          | "Getting your library ready", "This only happens once and can take a few minutes.", "Asking your server for your library…" | busy, "WARMING UP THE CHANNELS"   |
| none for 15 s                        | WaitingForNetwork | the same, with "Waiting for your network…"                                                                                 | shrug, "NO SIGNAL. STILL TRYING…" |
| items in (series, collections after) | Syncing           | the same, with "{n} of {total} programmes", or "{n} programmes so far" when no total came; the bar                         | busy, "WARMING UP THE CHANNELS"   |
| the lineup is being planned          | Building          | "Building your channels…", a bar with no end, no count                                                                     | busy, "BUILDING YOUR CHANNELS"    |
| the load is done                     | Done              | "Your library is ready", "Tuning in…", a full bar; live TV after 1.5 s or on a key                                         | cheer, "WE'RE ON THE AIR!"        |

`LoadProgress.itemsTotal` is new: the server gives each library's total with its first page, so the total is the sum of the libraries
walked so far and grows as the next library starts. The bar therefore never goes back (a high-water mark in the screen); the count line
shows the real numbers.

## Differences

- **Failed:** a failed first load shows Fire's panel: "Your library isn't ready yet", the app's error line, Stan shrugging ("BIT OF TROUBLE"),
  and Retry with focus, or "Sign in again" when the sign-in was refused. Vega adds Back (sign out, return to sign-in) beside Retry, as its
  failed screen always had; Fire's only way out is the platform's Back. Fire's error table gives a message and a details line, and the cause's class names; Vega shows the table's message and details
  (`setup/errorCopy.ts`), and no cause words (the Vega client's say nothing more, as on sign-in).
- **Number format:** Fire formats with the TV's locale; Hermes has no locale data to ask, so English grouping ("12,345") is written out.
- **Keys:** during the cheer any key press (`useTVEventHandler`, press not release) and Back skip it, as on Fire. Fire passes volume keys
  through; Vega's handler is not given them as far as is known (not measured on a stick).
- **Back while it syncs:** held, as on Fire (its #1083), until the cheer or a failure. Fire lets go while the channels build because
  its library is saved by then; Vega's is not, so it holds through that too.
- **Cheer still:** Fire keeps the cheer's last frame drawn over live TV until it has a picture (`FirstSyncCheerStill`). Not built: Vega's
  live screen has no stand-by card to cover (open for the device check).
- **Dozing:** the screen never dozes (Stan is busy), as on Fire; other setup screens doze after a minute (`stan/useDoze.ts`).
