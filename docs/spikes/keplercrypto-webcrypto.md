# keplercrypto's WebCrypto layer: evaluated, not used (#60)

`@amazon-devices/keplercrypto` 2.1.4 ships a Web Crypto shim (`dist/webcrypto`: `new WebCrypto().crypto.getRandomValues(typedArray)`,
`.crypto.subtle` with `generateKey`, `importKey`, `encrypt`/`decrypt` for `AES-GCM` with `iv`, `additionalData` and `tagLength`, the tag
appended by the standard). The session store's second backend (`docs/design/secret-store.md` §4b) uses the native-style `Crypto`
class instead. Why, and what would change it. Read from the installed typings only; nothing here was run on a device.

**Why not now**
- **The documented approach.** Amazon's answer for storing a secret in an app (community forum t/29745) names the `Crypto` API:
  a generated AES key, `Crypto.getRandom` for the nonce, `/data` through the File System API. The Web Crypto layer is described
  as "a subset of the W3C Web Crypto standard" to help code that already uses it. The `Crypto` class is the primary surface.
- **The randomness source is equally unverified for Web Crypto.** `getRandomValues` is a different call, synchronous and
  filling a typed array in place; whether it reads the same native source as `Crypto.getRandom` is not documented, and neither
  has been measured on a stick. Switching would trade one unverified source for another, so the one Amazon documents for this
  use stays. The source scan (`cryptoFileSources.test.ts`) bans the string `getRandomValues` so the two cannot be mixed by
  accident.
- **Both layers sit on the same native module**, so Web Crypto removes no native dependency; it only changes the JavaScript
  shape of the calls.
- **The tag convention is equally unverified.** The one advantage of Web Crypto here is that the standard says the tag is
  appended; but that is the shim's promise, and whether the shim keeps it on a stick has not been measured either. The
  `Crypto` class does not document it, so the store requires the sealed output to be exactly the plaintext's
  length plus 16 and opens the read-back once before it replaces anything: a platform that does not append the tag fails
  closed at the first save.

**What would change it:** the device check (`docs/spikes/vega-device-checks.md`, the crypto-file session store) shows
`encrypt` does not return the tag, or does not honour `additionalData` or `tagLength`; then the Web Crypto `subtle.encrypt` /
`decrypt` pair is the fallback for the cipher only (keep `Crypto.getRandom` for the nonce unless that also fails, and say so
in the design doc first).
