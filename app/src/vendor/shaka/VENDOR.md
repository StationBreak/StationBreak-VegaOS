# Vendored: Shaka Player for Vega

Amazon's documented way to play HLS on Vega is MSE mode with a JS player; the guide uses Shaka Player with Amazon's
Vega patches ("Play adaptive content (HLS/DASH) with Shaka Player", Vega docs). There is no npm package: Amazon ships a
tarball of patches and polyfills, and the app builds Shaka from it. This folder holds that build and nothing else. Do
not edit the files here by hand except as listed under "Local changes"; rebuild instead.

## Licence

- `shaka-player.hls.js` and `shaka-player.hls.d.ts`: Shaka Player, Apache-2.0 (licence header kept in the file), with
  Amazon's Vega patches applied at build time. The patches carry no licence or copyright header of their own.
- Not vendored: the package's polyfill files and sample wrapper. They are marked "AMAZON PROPRIETARY/CONFIDENTIAL"
  and refer to a LICENSE.TXT the package does not include, so the app does not copy them. It installs the same
  browser globals with its own code (`src/live/player/shakaGlobals.ts`), from the platform package
  `@amazon-devices/react-native-w3cmedia` the app already depends on.
- The patch files themselves are not in this repository either (their headers also name the Amazon engineers who
  wrote them); their checksums are below, and the package is kept by the maintainer.

## Source

- Package: `shaka-rel-v4.16.13-r1.2-devices_scope.tar.gz` from `https://amzndevresources.com/vega/media-player/`
  (linked from the Vega docs page above). The URL is not versioned, so a copy is kept privately by the maintainer.
- Package sha256: `1c06ca1c8502680f2e41609f7feb7483b5a16a78ec670e71a17eb3813e17d120`
- Upstream: https://github.com/shaka-project/shaka-player, tag `v4.16.13`,
  commit `969d23b040e5e2e19e06d99d27ff6ad2c24fc45f`. After checkout, check `git rev-parse HEAD` matches.
- Build: the package's `scripts/setup.sh`: `git clone https://github.com/shaka-project/shaka-player.git`,
  `git checkout -b amz_4.16.13 v4.16.13`, `git am shaka-patch/*.patch -3`, `python3 build/all.py`.
- Toolchain used (2026-11-16): OpenJDK 27, Python 3.14.7, Node v25.2.1, npm 11.6.2; Closure Compiler
  `google-closure-compiler-java` 20251027.0.0 (from Shaka's own package-lock). A second build to confirm the output
  checksum is reproducible has not been done yet.

## Files and checksums (sha256)

| File | As built | As vendored |
|---|---|---|
| `shaka-player.hls.js` (`dist/`, release, HLS only) | `304210c03c3c9f08f958c0b4c3f75abf54c158476e472e4862591a8c2d3524ab` | `a033a01a720557753d63d3993029e5dcb21d93dfcadc05b271cff4a51d2a3adb` |
| `shaka-player.hls.d.ts` (`dist/`) | `3a923f5ed668dd12a537eb01923c4fe496a05082f63cf58bd27d15d3c5b7240a` | `a3f1aa2cf6fc84c1f3c11798f08c4ded8f52bbdf65f597f4d0604a10904d1802` |

bundle-sha256: a033a01a720557753d63d3993029e5dcb21d93dfcadc05b271cff4a51d2a3adb
dts-sha256: a3f1aa2cf6fc84c1f3c11798f08c4ded8f52bbdf65f597f4d0604a10904d1802

(The two lines above are read by `src/live/player/shakaBundle.test.ts`: a file that differs fails the tests.)

## Local changes (exact)

`shaka-player.hls.js`, three replacements, each of a string that occurs exactly once:

1. Shaka's console sinks. The release build wires its always-on `alwaysWarn` / `alwaysError` (and every log level) to
   `console.*`, and some call sites pass whole request objects (URL with token, headers), serialised errors or subtitle
   text. This expression is replaced with `void 0`, so the sinks keep their empty defaults (`function Za(){}` and
   `function $a(){}`, defined just before):

   ```
   window.console&&((new Map).set(1,function(){return console.error.apply(console,y(Ka.apply(0,arguments)))}).set(2,function(){return console.warn.apply(console,y(Ka.apply(0,arguments)))}).set(3,function(){return console.info.apply(console,y(Ka.apply(0,arguments)))}).set(4,function(){return console.log.apply(console,y(Ka.apply(0,arguments)))}).set(5,function(){return console.debug.apply(console,y(Ka.apply(0,arguments)))}).set(6,function(){return console.debug.apply(console,y(Ka.apply(0,arguments)))}),
   $a=function(){return console.warn.apply(console,y(Ka.apply(0,arguments)))},Za=function(){console.error.apply(console,y(Ka.apply(0,arguments)))})
   ```

2. The Promise polyfill's unhandled-rejection report (unused on Hermes, which has native promises), replaced with
   `void 0`:

   ```
   var h=ea.console;typeof h!=="undefined"&&h.error(g.i)
   ```

3. The source map comment, removed (the map is not vendored):

   ```
   //# sourceMappingURL=shaka-player.hls.map
   ```

The file then contains no `console` at all. `src/logLines.test.ts` checks that, and `shakaBundle.test.ts` loads the
bundle with every console method spied on and checks Shaka prints nothing on a bad configuration (the unpatched
build prints an error there).

`shaka-player.hls.d.ts`: in its `// Generated from` comments, the build machine's directory up to and including
`scripts/shaka-player/` is replaced with `shaka-player/`.

## Notes for the adapter

- Never log or stringify a `shaka.util.Error`: its `toString` is `JSON.stringify(this)`, and `data` holds request URIs,
  headers and response text. It does not extend `Error`. Every Shaka promise (`attach`, `load`, `unload`, `destroy`)
  must be caught and reduced to `code`, `category` and `severity` (numbers) before anything else sees it, or React
  Native's own handler for an unhandled rejection or uncaught error would print it whole.
- With the sinks gone, a bad `configure` key fails silently: check `configure`'s boolean result.
- Load the bundle only through `shakaLib()` in `shakaEngine.ts`, never with a static import: it reads
  `navigator.userAgent` and `document` while it loads, and they exist only after `installShakaGlobals()`. A static
  import loaded it with the engine module and the first tune on the stick threw (`shakaBundle.test.ts` pins the order).
- `shakaGlobals.ts` sets only names the bundle reads. React Native's `window` is the global object, so each is set
  for the whole app. Set outright (no React Native global has them): `document`, `MediaSource`, `VTTCue`,
  `HTMLMediaElement`, and `navigator.requestMediaKeySystemAccess` / `mediaCapabilities` / `userAgent`. Filled only
  when missing: `TextDecoder`, `crypto.subtle`, `crypto.randomUUID` (an existing `crypto` is kept), `atob`, and the
  window's `addEventListener` / `removeEventListener`. Tests pin that list, both with the fillable globals present
  and with them missing (as on the device), and pin the published `crypto` to `subtle` and `randomUUID`. `document.createElement` hands back the
  player only for "video".
- When Hermes has no `crypto`, the install publishes one with only `subtle` (the platform's: enough for AES-128 HLS)
  and `randomUUID`, and no `getRandomValues`. A library that sees a global `crypto` and calls `getRandomValues` or
  `subtle.digest` would throw rather than fall back. The device ID already checks for `getRandomValues`.
- Whether Hermes on the stick has `atob` is not checked yet; if it does, `base-64` and its fill are dead and go.
- Not provided, and not needed for clear HLS in MSE mode: `MediaKeys` / `MediaKeySystemAccess` (so Shaka reports DRM
  unsupported), `navigator.onLine` (so Shaka never disables a failing variant as offline), `btoa` (clearkey only),
  and DOM methods on the inert elements (`classList`, `appendChild`, `setAttribute`), so Shaka's `UITextDisplayer`
  must not be used. src= mode text tracks are out of bounds (Shaka appends a "track" element with the URL to the
  player there).
- Set the player (`setShakaMediaElement`) before anything in Shaka checks support: its support probes call
  `canPlayType` on what `document.createElement("video")` returns.
- Be careful with `shaka.polyfill.installAll()`: its prefixed-EME polyfill sets `src = "about:blank"` on
  `document.createElement("video")`, which is the real player here. Install only the polyfills needed, or check
  that one cannot run on Vega.
- The "logs nothing" guarantee stops at the platform package: `@amazon-devices/react-native-w3cmedia` logs through
  `console` at INFO by default (`dist/LogUtils.js`), and its `TextTrackImpl` constructor logs a text track's URI at that
  level (and `MediaPlayer` logs an added text track's URI and label at DEBUG, off by default). Its
  `LogUtil.setLogLevel` is not exported from the package index. Its caption timing (`TimeMarchesOnAlgo`,
  `renderActiveCues`) also prints every rendered cue, with its text, at WARN. Settled for #88/#149 by
  `live/player/platformLogging.ts`: after every new player (each constructor resets the level) the level is set to NONE
  (release) or ERROR (debug) through `dist/LogUtils`, one of the package's system modules, and the engine adds a
  subtitle only when that level is confirmed. Shaka's own text displayer adds tracks with no URI. There is no supported
  way to set the level (`W3CMEDIA_LOG_LEVEL` in `dist/LogLevel.js` is a compile-time constant, 3 = INFO, and
  `initializeLogging` in the `MediaPlayer` constructor is the only place that resets the level), so the app sets it after
  each player is made (`w3cPlatform.createPlayer`, in that order: `w3cPlatform.test.ts`). Read for #149 at 2.3.5: the
  values the `LogUtil.error` lines print are fixed tags, numbers, ids, error codes, mime types, codecs and capability
  configuration values, plus three `error` objects (from mime parsing and capability checks, and from the native
  player-session calls); none was found to carry a URL, URI or cue text, so ERROR is safe in a debug build, and the
  `error` objects are the first thing the device check looks for. Two `console.log` lines in `MediaPlayer` bypass the
  level (the autoplay cache and the pitch multiplier) and carry nothing sensitive. `w3cmediaLogging.audit.test.ts` pins
  that reading to the package version and to the exact list of values printed, per file: an upgrade, a new value, a
  reviewed name used in another file, or a way of logging the test cannot read fails it until the logging has been read
  again. Not audited: the WARN/INFO/DEBUG/VERBOSE calls (they print nothing at the level the app leaves, so they rest
  entirely on the runtime check in `quietPlatformLogs`; they do carry URIs and cue text) and the package's Hermes
  `SystemBundles/`. Residuals: the audit covers the npm copy, while on a stick `LogUtils`, `LogLevel` and
  `LogLevelInitializer` come from the OS (the package's SystemModules list) and an OS update can change them on its own;
  `keplermediadescriptor` (a dependency of the player) calls `console.debug`/`console.error` directly with capability
  queries (mime types, codecs, bitrates; no URL) and ignores the level; until the first player is made the level is INFO
  (only mime and codec strings print then); native pipeline logs are outside JavaScript. Still to check on a device: what
  the real `VideoPlayer` path prints at the default level, and that no `api_key=`, URL or cue text reaches the device log
  (device verification waits for Phil's go).
- Keep CMCD off (Shaka's default). Shaka stores a `common-access-token` response header per host and sends it back to
  that host; harmless unless the server sends one.

## Updating

Download the newer package from the Vega docs page, check its sha256, read `scripts/setup.sh`, run it, copy the two
files, re-apply the local changes, update the checksums and `bundle-sha256` here, and run the app's tests.

## Patch checksums (sha256, from the package's `shaka-patch/`)

```
0bea91a4d716e9e2ef35c07cd493c3eb75998073ecddbe7bf1ebfef08ec139b1  0001-Fix-Shepard-security-issue.patch
1131c9e141369d7350cf448c53519eae1b2f489ccfd370730804ede8580842c8  0002-Use-video-as-default-mimetype.patch
4d0712b9886ba453b0f19e43bb491ad14f3869b25cb318c312034d5e5ee97310  0003-Fix-DASH-playback.patch
368e4a5025bfbe4a6e24bcac90019d5203cd3fc489c37fb2c0682db89012f88d  0004-Fix-in-xml-attribute-parsing.patch
0b208aa8f93bd7edae422376dc2b6695d0ca310d83327376f14dbcece1f20355  0005-HTTP-Redirect-and-startNumber-unavailability-Handlin.patch
6de2b5254be4ed4e3500959e1f8c00cb1afcc5ec7716c0fa3504dfd0c7dd0df3  0006-Convert-to-ArrayBuffer-when-using-TextDecoder.decode.patch
1f526b8a66a20e9e35c763f403699ee6ce6401f42e07b7a7efea3e0543a2aa30  0007-Convert-to-ArrayBuffer-during-source-buffer-append.patch
eb4b35e7c03483ac1319b97706f54980ab74c72fe5b3eab5d813d0114f8cd79f  0008-shaka-On-parity-with-4.3.6.patch
5782e4591a12e355a2a00dcdd82e09ccbaa24117336d972d3aab9fe9b04a3e20  0009-Fix-issues-in-shaka-for-Kepler-W3C-Media-support.patch
0f9a623e1e425df0d648773c6ea75fbc0395281ec6a4fee5d4df492ad914e0eb  0010-Temp-fix-issues-in-shaka-for-Kepler-W3C-Media-suppor.patch
e8d77bf117665c777416d456a42f6521a48749262de7f7a83c56467cbe715a76  0011-Fix-assignment-of-undefined-value.patch
003db4b172f995778eff2bf5cb2f3b50014b53bfc2c04c2fa511ce97c9d7e07b  0012-fix-dash-EventStream-parsing.patch
60e42d6fd6a780a7b1440816b6e51008a13107b5e7904e032be00682707b020d  0013-Resolve-build-errors.patch
6fda3d205e337102cbfab3912e7a42a858e0698be75cbc27e69c3a9d6e77f3d6  0014-Add-AmznFireTV-device-support.patch
9f79b73e3c2a30f7e86bd18b4dcfda13a6a3ae79c4e0d5acf958532b36360981  0015-Fix-Enable-TextTrack-in-v4.15.10-Properly.patch
9526c7b851635ffa97f86125d31fbc424d9370a67ed01c7bb5bab3aa5d3fef0d  0016-Added-AMZN_CHANGE-markers-for-Amazon-specific-code-m.patch
fe446b914a8b0499dfda1b278ccc59fd01cb708c465d867fb8f3a614dae4309b  0017-Avoid-using-ReadableStream-for-HTTP-fetch-and-reques.patch
3b5eb6a0953a948ad842b03ab20d4baf141961dcd5fe8f79ac74778beb4ea98a  0018-Add-cloning-decoding-info-logic.patch
fbcf375af8abdb132fc610ec75512c00e85a0649e2476c5800deba06bea687ce  0019-Add-spelling-exceptions-for-W3C-TM-native-properties.patch
eb6821915619317f39abcf12ec8804f68787f72a15aed4899a927d88f5f19cf4  0020-Fix-StallDetector-API-compatibility-and-add-missing-.patch
f807a8c2b828e1204c81b4738ea68675f9032b929eabad2b963e5e545bc505e9  0021-Fix-infinite-manifest-update-delay.patch
3c17d74ddea9824cffd5eb9cd7c23315e8e8783babb5c0de97aa1d9e13145e1e  0022-Fix-cloning-keySystemAccess-2-2.patch
15ae7efdfdf401c7fd09ff7ae30e26876427741a04132330321a37d89fcd7245  0023-Avoid-duplicate-segment-downloads.patch
415501164ed36ff2a436b8ad48321117f84b7f6b71b222cde4a6292e97b5561a  0024-Add-support-for-MPEG2-video-codec.patch
3e3a93a672cdb0ecf39c129b80f7116bb59134e47e133e8572bb4587390d9ebc  0025-Avoid-mediasource-reset-for-same-Mimetype.patch
7a2e24133dc9c0ce17a1604f8376f1ab0193b5bed28f322767c23a461c01aee3  0026-Add-AMZN_CHANGE-markers-and-remove-unused-initSegmen.patch
09cfb9c0315b65627caeff2acba5f6f2de1f076a0409749832566d45ff121d3a  0027-Support-dts-and-dtsh-variants.patch
9dbd4c116452eae5c5bae7a74a18de3c93bcd81a4b559ed8298eeb8f1ab8bdd3  0028-Increase-tolerance-for-duplicate-segment-downloads.patch
8319dcd0f663f2f7861cc520477cafd59d53c5e7ff915cf70946ac78aa95cd84  0029-EndOfstream-when-no-data-available-close-to-duration.patch
20a29f70218f2845f07728d91e775898698613c08ab164d93a677f91a0133655  0030-fix-tXml-Return-default-value-for-a-missing-attribut.patch
c4f6a4355e330d669f55d779aea462c9b32b7a5417a973466547fd23a32ecd26  0031-fix-Dom-Restore-clearSourceFromVideo-conditional-log.patch
d874d49e4d68aec043874e18e69c5a608cdf55379a1b4607663bf8e82aeae0ef  0032-adding-project-words.txt-and-removing-trailing-space.patch
0430a4353c615dd8d1d2a19ae8133f0ff9b48e7a52db5187a6bb0836bcdffb7b  0033-fix-DRM-Pass-keySystemAccess-by-reference-in-cloneDe.patch
```
