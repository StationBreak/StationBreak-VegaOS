# react-native-tscodegen-types@0.66.0: what it is and why it is in the lockfile (#60, crew:security on #261)

Adding `@amazon-devices/keplercrypto` 2.1.4 puts `react-native-tscodegen-types@0.66.0` in `app/package-lock.json`: keplercrypto
lists it as a dependency. npm marks that version deprecated with its generic text ("Package no longer supported. Contact
Support at https://www.npmjs.com/support for more info."). Checked by unpacking the pinned tarball (`npm pack`, which runs no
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

So the deprecation notice is npm's generic one for an abandoned helper package, not a finding about this one. Revisit when
keplercrypto drops the dependency (a new keplercrypto version), and remove the `overrides` entry then.
