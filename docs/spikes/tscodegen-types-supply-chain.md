# react-native-tscodegen-types@0.66.0: what it is and why it is in the lockfile (#60)

Adding `@amazon-devices/keplercrypto` 2.1.4 puts `react-native-tscodegen-types@0.66.0` in `app/package-lock.json`: keplercrypto
lists it as a dependency. npm marks that version deprecated ("Package no longer supported. Contact Support at
https://www.npmjs.com/support for more info."). Tarball integrity (npm's `sha512`, equal to the downloaded tarball's own hash and
to the lockfile entry): `sha512-4eIrg1iVZWRSBWx3WpmMSIPA/d83hrDc6fOLuu+H1g/1bjNsH6PhV4hZd2Jv4iujEkyp1uHgPcoG/XFme37a/w==`.
`app/src/lockPins.test.ts` fails if its version or that hash, or keplercrypto's or the file system package's, change in the
lockfile (so this note is redone). Checked by unpacking the pinned tarball (`npm pack`, which runs no
scripts and installs nothing) into a new empty directory and reading it:

- **No install scripts.** Its `package.json` has no `scripts` at all (so no `install`, `preinstall` or `postinstall`).
- **Tiny and mostly types.** Seven files: `index.d.ts` (3,992 bytes of TypeScript declarations), `index.js` (312 bytes: three
  `export const ... = require('react-native')...` lines re-exporting `TurboModuleRegistry`, `codegenNativeComponent` and
  `codegenNativeCommands`), `package.json`, `NOTE.md`, `README.md`, `CHANGELOG.md`, `CHANGELOG.json`. No binaries, no network
  code, nothing that reads files or the environment.
- **One dependency of its own:** `react-native ^0.60.6`. This is why the lockfile first grew by about 500 packages (a nested
  React Native 0.60 tree). `app/package.json` therefore has an `overrides` entry, `react-native-tscodegen-types` ->
  `react-native: $react-native`, which makes it use the app's own React Native, so the lock gains only this package and the two
  `@amazon-devices` ones.
- **Nothing in the app imports it at runtime.** No file under `app/src`, no config file, and no JavaScript file of
  keplercrypto's `dist` names it (a search of each found no match); keplercrypto's TypeScript uses its own declarations. A
  bundle includes only what is imported, so it is not in the app. Were something to import it, `index.js` would load the app's
  React Native, not a second copy.

**Updating the pins (the procedure).** `app/src/lockPins.test.ts` fails when keplercrypto, `@amazon-devices/kepler-file-system` or
this package changes version or integrity in `app/package-lock.json`. To update on purpose: (1) take the new version into a
new empty directory with `npm pack <name>@<version> --ignore-scripts` (nothing is installed or run), unpack it, and redo the
checks above (scripts, file list, dependencies, anything importing it); (2) confirm the lockfile integrity equals the
tarball's own `sha512`; (3) change the version and hash in the test and in this note in the same commit; (4) if keplercrypto
no longer depends on this package, remove the `overrides` entry and this note's package section.

**Maturity.** `@amazon-devices/kepler-file-system` 0.0.9 is a very early version (the 0.0.x line, one file-system turbo module
with no rename and no documented truncation behaviour). The backend leans on it for every save and load, so it is a maturity
risk for this feature: a change in its behaviour is caught by the device checks and, at run time, by the read-back and open
that a save does before it replaces anything, not by a version number.

The deprecation text looks like npm's generic wording for a package that is no longer supported (likely; **not verified**
with npm or the publisher, and it says nothing about this package's contents, which were read above). Revisit when
keplercrypto drops the dependency (a new keplercrypto version), and remove the `overrides` entry then.
