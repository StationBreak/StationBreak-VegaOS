# Vega Keystore Spike (issue #60)

**Question:** can a React Native for Vega app keep a persistent, non-exportable AES-GCM key in the OS keystore and use
it to seal the session blob, as the reference does with AndroidKeyStore (ADR-0009)?

**Result on the Vega Virtual Device (OS 2.0, x86_64), 2026-11-12: partial.**

- **Reachable.** An `idl-turbo-module` builds against `com.amazon.kepler.keystore`, `.crypto`, `.security` and
  `com.amazon.apmf` for aarch64, armv7 and x86_64. The app loads it and calls it.
  - The app credential comes from `/com.amazon.kepler.security` (`IKeplerSecurityModule.getCurrentContextCredential()`)
    with **no privilege** and no manifest entry.
  - The components are reached with `apmf::GetProcessObject()->getComponent(...)`. Declaring
    `/com.amazon.kepler.keystore@IKeystoreModule` as a manifest `needs` fails the build ("module dependencies declared
    in the application manifest are not found"), so it is not declared.
- **Blocked on the virtual device.**
  - All four private-keystore getters (`getMostSecurePrivateKeystore`, `getPrivateKeystore(TEE)`,
    `getPrivateKeystore(SOFTWARE)` and `getFastestPrivateKeystore`) throw `com.amazon.apmf.NotSupportedError`. The
    device's `libcrypto_component.so` implements only `getNamedKeystore` for this module.
  - `getNamedKeystore` with app-chosen names throws `InvalidArgumentError: Unknown named keystore`.
  - The hardware variant `/com.amazon.kepler.keystore.keyvault` fails to load on the virtual device (an undefined
    symbol in its backing library).
- **Not reached**, because no keystore was obtained: key creation, seal and open, tamper rejection, and persistence
  across a restart and a reinstall. The app code for all of them is written.

**So:** option 1 of #60 can be neither confirmed nor ruled out without a real Fire TV running Vega OS. On a stick,
run the spike unchanged. Its result answers the issue: which security level, whether the key persists, and whether
tampering is refused.

## Files

- `spike/keystore/module/`: the turbo module (`KeystoreSpike.cpp`, 232 lines).
  - It exposes `ensureKey`, `seal`, `open` and `removeKey`.
  - AES-256, GCM only, encrypt and decrypt purposes, `exportable(false)`, a 12-byte IV from `/dev/urandom`, plus AAD.
  - Results return as JSON text, synthetic bytes only.
  - In `CMakeLists.txt`, the IDL import packages are `com.amazon.kepler.keystore com.amazon.kepler.crypto
    com.amazon.kepler.security com.amazon.apmf` (not `KeplerCryptoInterface`).
- `spike/keystore/app/`: a helloWorld-based app. It ensures the key, opens a blob sealed on an earlier launch (kept in
  AsyncStorage), seals and opens a 32-byte synthetic blob, checks that a flipped ciphertext byte and a changed AAD are
  refused, and walks a throwaway key through remove. It POSTs its results to `http://10.0.2.2:8765/`, a collector on
  the desktop; on a stick, use the desktop's LAN address.
- `spike/keystore/rebuild.sh`: rebuilds and packs the module, then rebuilds the app.

## Build notes

- Generate with `vega project generate -t idl-turbo-module -n KeystoreSpike -o <dir> --idlPackage
  KeplerCryptoInterface`. The flag is required, but its value is not the IDL package name.
- Build both `npm run build:debug` and `npm run build:native:release` in the module. A Debug app uses the debug native
  output. Then `npm pack` it.
- The app installs the module from the packed tarball (`file:../amazon-devices-keystorespike-0.0.1.tgz`). A `file:`
  link to a directory fails in Metro.
- AsyncStorage must be `2.1.9000000000-rn-83`, because `~2.0.0` conflicts with react-native-kepler 4.x. The build
  prints a compatibility warning for it but succeeds.

This is spike code: not reviewed for production, and not used by the app.
