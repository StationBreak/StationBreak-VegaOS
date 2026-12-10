# StationBreak for Vega OS (`app/`)

The React Native for Vega app. It was created from the Vega SDK 2.x `helloWorld` template:

```
vega project generate -t helloWorld -n StationBreak --packageId tv.stationbreak.app
```

Package id `tv.stationbreak.app`, manifest title "StationBreak". React Native 0.83, `@amazon-devices/react-native-kepler`
~4.0, Hermes.

## What it does now

Sign in to a Jellyfin 12 server (Quick Connect first, or a typed address, user and password), keep the session on the device (the
keystore, `src/keystore/`; sign-out drops it), page the user's libraries into a `RuleSnapshot`, plan the lineup, build today's
channel days and play them as live TV, with the guide, channel management and Family Mode. "Use demo data" keeps the synthetic
path below.

The sign-in screen offers only what the client allows for the typed address (`SessionService.availability`, which asks
`JellyfinMediaServer.signInAllowed`): password fields and button, a Quick Connect button, or one line saying that signing in
is not available for that address. Both sign-ins work in every build (`CLIENT_OPTIONS` in `src/session/client.ts`, issue #46
on the strength of the Fire TV stick measurements); the transport follows redirects, so every answer's origin is checked
afterwards, and the accepted residual is in `docs/known-limitations.md`.

### The debug-only sign-in path (issue #46)

A first demo on the Vega Virtual Device needs a session, so a **debug build only** (`__DEV__`) switches on two
allowances, in one place, `src/session/client.ts` (`debugClientOptions`, driven by the single constant `DEBUG_BUILD`):

1. Quick Connect over `https` (`allowBodySecretOverHttpsOnly`), on the strength of the virtual-device redirect
   measurements, not of a stick: stick measurements are still owed. Type the `https://` address.
2. Password sign-in over `http` to the host `10.0.2.2` only (`debugPasswordSignInToEmulatorHost`), any port: where the
   virtual device reaches a throwaway test server (`tools/throwaway-server/`, synthetic media, generated throwaway
   credentials). Type `http://10.0.2.2:<port>`. No other host, name, IPv6 address or pattern is accepted, and every
   other credential route stays refused. The cleartext step of the sign-in still applies.

**Accepted residual, stated plainly:** the transport follows redirects, so a server at `10.0.2.2` that answers the
password POST with a 307 or 308 makes the transport send the same body, password included, to wherever the redirect
points. Nothing stops that and no test covers it. It is accepted for debug builds on the virtual device only, where the
server is the throwaway one and the credentials are generated throwaway ones; a release build cannot reach this path.
Never use a real server, account or password with a debug build.

Which sign-in may store its session: `SessionService` stores a session only from the current attempt. One that answers
after the user left (demo data, Back, another attempt) or after the app closed (`close()`) is revoked on the server and
never reaches the holder, the screen or a load. A failed server load's Back signs out, as a finished one's does.

The screen shows a "Debug build" line when these are on. The transport's strip-`Authorization` flag is debug-only too, so a release build cannot make token calls at all until the stick measurements in #46 exist (a release blocker). A release build does not have them: Metro bundles Release
with `__DEV__` false (`react-native build-vega --build-type Release` bundles with `dev: false`; the built Release
bundle contains `DEBUG_BUILD = false`, the Debug one `__DEV__`), the options object is empty, and a test
(`client.test.ts`) proves a release configuration cannot sign in with a password to any address and that no other
source file can switch an allowance on. Never use a real server, account or password with a debug build.

The synthetic path, as it was:

A first proof that the engine runs on Vega's Hermes. On launch it builds a synthetic library in memory
(`packages/core/src/testing/syntheticLibrary.ts`), plans a lineup with `LineupPlanner.plan`, builds today with
`channelDays`, and shows the on-air channels (number, name, what is on now) with the time the plan and the day took.
Rows take D-pad focus. No sign-in, no server, no playback, no network. Synthetic data only.

In a debug build only (`__DEV__`), it also POSTs its timings to `http://10.0.2.2:18741/report`, the desktop's
loopback as the Vega Virtual Device sees it, if something is listening (see `docs/spikes/vega-device-checks.md`). A
release build sends nothing.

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

`npm run build` (release) is the same with `--build-type Release`.

Without the SDK, these work and are what CI runs (job `app`): `npm ci`, `npm run lint`, `npm run typecheck`,
`npm test`. Building the `.vpkg` needs the SDK, so CI does not build it.

## Layout

- `src/session/`: the in-memory session holder, sign-in and sign-out (`SessionService`), the client wiring, the
  user-facing error text. `src/signin/`: the sign-in screen.
- `src/data/`: the `LineupSource` seam. `SyntheticLineupSource` (wraps `runEngine`) and `ServerLineupSource` (pages the
  library, `snapshotBuilder.ts`, then `plan.ts`) return the same `LineupResult`: `lineup`, `days` (today's channel
  days), `channels` (list rows) and counts. `data/testing/fakeJellyfin.ts` is the synthetic server the tests use.
- `src/runEngine.ts`: the engine run (no React or Vega imports; unit-tested under Jest).
- `src/App.tsx`: the screen. `src/report.ts`: the debug timing report. `src/globals.d.ts`: globals Hermes has that the
  type libraries lack (`TextEncoder`, `TextDecoder`, `performance`).
- `manifest.toml`, `app.json`, `index.js`: the Vega package and entry point.
