# StationBreak for Vega OS (`app/`)

The React Native for Vega app. It was created from the Vega SDK 2.x `helloWorld` template:

```
vega project generate -t helloWorld -n StationBreak --packageId tv.stationbreak.app
```

Package id `tv.stationbreak.app`, manifest title "StationBreak". React Native 0.83, `@amazon-devices/react-native-kepler`
~4.0, Hermes.

## What it does now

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

- Metro (`metro.config.js`): `watchFolders` has `packages/core`; `resolver.extraNodeModules` maps `@stationbreak/core`
  to it; `nodeModulesPaths` lets the engine's files find babel helpers in the app's `node_modules`.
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

- `src/runEngine.ts`: the engine run (no React or Vega imports; unit-tested under Jest).
- `src/App.tsx`: the screen. `src/report.ts`: the debug timing report. `src/globals.d.ts`: globals Hermes has that the
  type libraries lack (`TextEncoder`, `TextDecoder`, `performance`).
- `manifest.toml`, `app.json`, `index.js`: the Vega package and entry point.
