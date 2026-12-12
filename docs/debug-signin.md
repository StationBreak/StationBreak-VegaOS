# Debug sign-in preset (debug builds only)

A device test on a Fire TV stick should not need anyone to type a password. A debug build can carry a **sign-in preset** for
the throwaway test server (`tools/throwaway-server`: synthetic media, generated credentials). The preset fills the address
(on the server step, after Welcome), then the user and password (on the sign-in step, when its address is the preset's). It does not
press anything: the tester (or a key script) still presses Get started, Test and Continue, gives the plain-http yes in the dialog
("Connect anyway"), and presses Sign in. After a failure the password is empty again, so a wrong preset is never retried on its own.

## Use

```sh
cd app
node scripts/debug-preset.js <throwaway dir>/credentials.env http://<laptop's private IPv4>[:port]
npm run build:debug        # build/armv7-debug/*.vpkg (and the other targets)
```

When the device test ends, empty it: `node scripts/debug-preset.js --clear` (or tear the server down). While it is filled, every
debug build and every `npm start` session carries it: Metro serves the bundle to the whole LAN, and a debug `.vpkg` holds the
values in cleartext. **Never share or upload a debug `.vpkg` built with a filled preset.** `--ensure` (run before test, lint,
start and build:debug) prints a reminder while it is filled.

## The rules it keeps

- **Throwaway server only**, non-admin user (`SB_USER`, `SB_USER_PASSWORD`). Never a real server.
- **Plain http to a private IPv4 literal only** (10/8, 172.16/12, 192.168/16; no loopback, no hostname, no path), the same
  hosts a throwaway test server on a LAN has. The script refuses anything else, and the app checks again
  (`app/src/signin/debugPreset.ts`, `debugPresetOf`).
- **Debug builds only.** `debugPresetOf` returns null unless `DEBUG_BUILD` (`__DEV__`).
- **Never in a release build.** `App.tsx` requires the file only under the literal `__DEV__`, which a Release bundle folds
  to `false` before collecting dependencies, so the file is not bundled at all, whichever tool runs the build
  (`react-native build-vega`, `vega build`, the IDE). As a second layer, `npm run build:release` (and `npm run build`) empties
  the file first (`prebuild:release`).
- **Never committed.** The file, `app/src/signin/debugPreset.local.ts`, is git-ignored and written with mode 600. `npm test`,
  `lint`, `typecheck`, `start` and `build:debug` create it empty if it is missing.
- **Never printed.** The script prints no value; the app never logs the preset, and the password field stays masked.

`app/src/signin/debugPreset.test.ts` checks these rules: the address rules, debug-only, the gitignore entry,
the release hook, and that only `App.tsx` requires the file, under `__DEV__`.

## Release checklist step

The test above checks the source, not a built bundle (CI has no Vega SDK). Before a release, fill the preset with a made-up
sentinel user, run `npx react-native build-vega --build-type Release` directly (not through npm), check that
`grep -ac <sentinel> build/lib/rn-bundles/Release/*` finds nothing, then `node scripts/debug-preset.js --clear`.
