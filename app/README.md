# StationBreak for Vega OS (`app/`)

The React Native for Vega app. It was created from the Vega SDK 2.x `helloWorld` template:

```
vega project generate -t helloWorld -n StationBreak --packageId tv.stationbreak.app
```

Package id `tv.stationbreak.app`, manifest title "StationBreak". React Native 0.83, `@amazon-devices/react-native-kepler`
~4.0, Hermes.

## What it does now

Sign in to a Jellyfin 12 server (a typed address, user and password, or Quick Connect), keep the session on the device (the
keystore, `src/keystore/`; sign-out drops it), page the user's libraries into a `RuleSnapshot`, plan the lineup, build today's
channel days and play them as live TV, with the guide, channel management and Family Mode. "Use demo data" (debug builds only) keeps the synthetic
path below.

A session is kept only when its address needs no cleartext yes (`cleartextNeedsConfirmation`, `packages/core/src/model/serverAddress.ts`). `https` is
kept. `http` is kept only for a private host typed with its `http://` (an RFC 1918, link-local or loopback IP literal, a name with no dot, or a
`.local` or `.home.arpa` name). `http` to any other host, or to a bare host the app tried over `http` as a fallback, needs the yes, and that
session is never stored: it is lost when the app restarts, and the yes prompt says so (`docs/known-limitations.md`; the owner may change this).

The sign-in screen offers only what the client allows for the typed address (`SessionService.availability`, which asks
`JellyfinMediaServer.signInAllowed`): password fields and button, a Quick Connect button, or one line saying that signing in
is not available for that address. Both sign-ins work in every build (the transport sets `redirectsStripAuthorizationAndAreReported`, issue #46
on the strength of the Fire TV stick measurements); the transport follows redirects, so every answer's origin is checked
afterwards, and the accepted residual is in `docs/known-limitations.md`.

### What only a debug build does

A debug build (`__DEV__`, set by Metro from the build type; `DEBUG_BUILD` in `src/session/client.ts`) differs from a release build in three
ways, none of which changes what the client allows:

1. **A sign-in preset** for a throwaway test server (synthetic media, generated credentials): `scripts/debug-preset.js` writes the git-ignored
   `src/signin/debugPreset.local.ts` from the throwaway server's `credentials.env`, and `debugPresetOf` fills the sign-in fields from it
   only in a debug build and only for plain `http` to a private IPv4 literal. The person or test still presses Sign in and gives the
   plain-`http` yes. Every release build empties the file first (`prebuild:release`). See `docs/debug-signin.md` and
   `tools/throwaway-server/`. Never use a real server, account or password with a debug build.
2. **Trace lines** (`src/debugTrace.ts`): fixed words and whole numbers on the console for device tests; a release build prints nothing.
3. **The timing report** (`src/report.ts`): the demo path POSTs its timings to `http://10.0.2.2:18741/report`, the desktop's loopback as the Vega
   Virtual Device sees it, if something is listening (`docs/spikes/vega-device-checks.md`). A release build sends nothing.

Which sign-in may store its session: `SessionService` stores a session only from the current attempt. One that answers after the user left
(demo data, Back, another attempt) or after the app closed (`close()`) is revoked on the server and never reaches the holder, the screen or a
load. A failed server load's Back signs out, as a finished one's does.

### The demo data

"Use demo data" builds a synthetic library in memory (`packages/core/src/testing/syntheticLibrary.ts`), plans a lineup with
`LineupPlanner.plan` and builds today with `channelDays`, with no sign-in, no server and no network, and shows it in the guide. Synthetic
data only.

## It is not an npm workspace

The root `package.json` workspaces are `packages/*` only. The app has its own `package.json` and
`package-lock.json`, and its own `node_modules`. The React Native template pins its own prettier (here 3, as the root),
typescript (5.8 against the root's 5.5), eslint config, jest preset and React; in one workspace they were hoisted into
the root `node_modules` and mixed with the root's tool versions. Keeping them apart leaves the root `npm ci`, lint, build
and test as they were, with no Vega or React Native packages.

The app reads `@stationbreak/core` from its TypeScript source, with no build or copy in between:

- Metro (`metro.config.js`): `watchFolders` has `packages/core` and `packages/jellyfin`; `resolver.extraNodeModules` maps
  `@stationbreak/core` and `@stationbreak/jellyfin` to them; `nodeModulesPaths` lets the engine's files find babel helpers in the app's `node_modules`.
- TypeScript (`tsconfig.json`) and Jest (`jest.config.js`): the same mapping.
- `packages/core` still imports nothing from React, React Native or `@amazon-devices`. The app imports deep paths
  (`@stationbreak/core/src/engine/...`) because the package's `index.ts` exports only the lower layers.

## Install and build

Needs Node 20+ and the Vega SDK (`source ~/vega/env` in every shell that runs `vega`).

```
cd app
npm ci
npm run build:debug      # build/x86_64-debug/app_x86_64.vpkg (also aarch64 and armv7)
vega virtual-device start      # if `vega device list` shows nothing
vega run-app build/x86_64-debug/app_x86_64.vpkg
```

`npm run build` (release, `npm run build:release`) is the same with `--build-type Release`; it writes `build/<arch>-release/app_<arch>.vpkg` (the
stick is armv7) and needs no signing key. Nothing is submitted or uploaded by it.

Without the SDK, these work and are what CI runs (job `app`): `npm ci`, `npm run lint`, `npm run typecheck`,
`npm test`. Building the `.vpkg` needs the SDK, so CI does not build it.

## Layout

- `src/session/`: the session holder, sign-in and sign-out (`SessionService`), the client wiring, the user-facing error text.
  `src/signin/`: the sign-in screen. `src/keystore/`: where the session is kept on the device.
- `src/data/`: the `LineupSource` seam. `SyntheticLineupSource` (wraps `runEngine`) and `ServerLineupSource` (pages the
  library, `snapshotBuilder.ts`, then `plan.ts`) return the same `LineupResult`: `lineup`, `days` (today's channel
  days), `channels` (list rows) and counts. `data/testing/fakeJellyfin.ts` is the synthetic server the tests use.
- `src/runEngine.ts`: the engine run (no React or Vega imports; unit-tested under Jest).
- `src/App.tsx`: which screen is up (sign-in, libraries, live TV with the guide, channels) and the app-wide wiring. `src/live/`: live TV,
  playback and the Settings sheet. `src/guide/`: the guide. `src/channels/`: channel management. `src/kids/`: Family Mode (the PIN lock,
  its pad, the idle fallback and hours of operation). `src/layout/`: themes, screen fit and scaling. `src/report.ts`: the debug timing
  report. `src/globals.d.ts`: globals Hermes has that the type libraries lack (`TextEncoder`, `TextDecoder`, `performance`).
- `manifest.toml`, `app.json`, `index.js`: the Vega package and entry point.
