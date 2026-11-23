# Vega Device Checks

Run on 2026-11-11 on the **Vega Virtual Device** (Vega SDK 2.0.13986, Vega CLI 1.4.9, x86_64), using the SDK's
`helloWorld` template (React Native 0.83, `@amazon-devices/react-native-kepler` 4.0). This is the emulator, not a Fire
TV Stick. Its network stack and JavaScript engine are the Vega OS ones, but the run should be repeated on a stick
before release.

The app is `spike/device-checks/App.tsx` (it replaces the template's `src/App.tsx`). The server is
`spike/device-checks/redirect-server.js`, which listens on the desktop's loopback and is reached from the virtual
device at `10.0.2.2`. All data is synthetic.

## Redirects (the "redirect smoke test")

Port 18731 answers each request with the redirect code it asks for, pointing at port 18732: a different origin. Port
18732 records which headers and body reach it. Every request sends `Authorization: MediaBrowser Token="..."`, uses
`redirect: "manual"`, and POSTs carry a synthetic secret in the body.

| Code | GET | POST | DELETE |
|------|-----|------|--------|
| 301 | followed, auth stripped | followed **as GET**, auth stripped, body dropped | followed, auth stripped |
| 302 | followed, auth stripped | followed **as GET**, auth stripped, body dropped | followed, auth stripped |
| 303 | followed, auth stripped | followed **as GET**, auth stripped, body dropped | followed, auth stripped |
| 307 | followed, auth stripped | followed as POST, auth stripped, **body forwarded** | followed, auth stripped |
| 308 | followed, auth stripped | followed as POST, auth stripped, **body forwarded** | followed, auth stripped |

`XMLHttpRequest` behaves the same way (a 302 GET is followed and its auth is stripped).

What the app sees: `status` 200 (the final response), `url` is the redirect target, and `redirected` is `undefined`.
No 3xx status and no `opaqueredirect` ever reaches JavaScript.

An earlier run sent the token in a custom `X-Emby-Authorization` header. That header was **kept** on the cross-origin
redirect. Only the standard `Authorization` header is stripped, which is the Fetch rule for a cross-origin redirect.

### What this means

- **`redirect: "manual"` is ignored.** The platform follows every redirect before JavaScript sees anything, so
  `RawTransport.refusesRedirects` must stay false for the fetch transport. `ApiClient` therefore refuses, per call and
  with `TransportUnsafe`, whatever needs a transport that refuses redirects (password and Quick Connect sign-in).
- **`Authorization` was dropped on a port change (round one) and a host change (round two).** A scheme change and an
  A to B to C chain were not run, and on an A to B to A chain it was sent again at the last hop (the origin the token
  belongs to). It holds only while the token is in the standard header: never in a custom header (one was kept), a
  query string or a cookie. The one query-borne secret, the Quick Connect `Connect` code, is an accepted residual (see
  the section below).
- **A 307/308 forwards a POST body to the other origin.** The sign-in call (`AuthenticateByName`) puts the password in
  the body, so a server, or anything between, that answers sign-in with a 307 to another host receives the password.
  Other POST bodies (reports, playback info) hold item ids and positions, not secrets.
- **A same-origin redirect keeps the header** (not tested in the first round; the second round measured it: kept). Same origin means the same
  server, so this matches the redirect policy's intent only loosely: the policy also pins the subpath.

What the transport may then rely on is a security decision, tracked in an issue. It is not settled by this spike.

## Hermes: Unicode property escapes and other built-ins

| Check | Result |
|-------|--------|
| `/^[\p{Cf}\p{Cn}\p{Co}\p{Cs}]$/u` on U+200B, U+0378, U+E000, lone U+D800 | true for all four |
| the same on `A` | false |
| `/^[\p{Mn}\p{Me}]$/u` on U+0301 and U+20DD | true |
| `/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u` on U+2028; the wider class on U+0007 | true |
| `/^[\p{Cn}]$/u` on U+E0080 (unassigned, astral) and U+1D400 (a letter) | true, false |
| `2n ** 64n - 1n` | `18446744073709551615` |
| `'é'.normalize('NFC') === 'é'` | true |
| `typeof Intl.Segmenter` | `undefined` (nothing in the port uses it) |

**The `\p{...}` classes in `serverText.ts`, `wire.ts` and `probeChecks.ts` work as written on Vega's Hermes**,
astral characters included. `BigInt` exists, as the 64-bit spike assumed.

## How to rerun

The apps read the server address from `spike/device-checks/host.local.ts`, which is git-ignored. Copy
`host.example.ts` to `host.local.ts` and set `HOST`: `10.0.2.2` on the virtual device, the workstation's LAN address on
a stick. Never commit that file or the address.

Virtual device:

1. `source ~/vega/env`, then `vega virtual-device start`.
2. `vega project generate -t helloWorld -n StationBreak --packageId tv.stationbreak.app -o <empty dir>`, then copy
   `spike/device-checks/App.tsx` over `src/App.tsx` and `host.local.ts` into `src/`.
3. `node spike/device-checks/redirect-server.js` (loopback only by default), then in the app directory run
   `npm install && npm run build:debug && vega run-app build/x86_64-debug/stationbreak_x86_64.vpkg`.
4. The app posts its results back to the server, which prints them under `REPORT`.

Stick (Developer Mode enabled, on the same network as the workstation):

1. Set `HOST` in `host.local.ts` to the workstation's LAN address.
2. Start the server with `SB_LISTEN=0.0.0.0 SB_REDIRECT_HOST=<that address> node spike/device-checks/redirect-server.js`.
   This exposes it on the LAN; it serves synthetic data only. Stop it when done.
3. Build as above and install the package built for the stick's architecture (see the `build/` directory) with
   `vega run-app`, with the stick selected as the target device.
4. For the second round use `App-cache.tsx` and `redirect-server2.js` the same way; also set `SB_HOST2` to a second
   address of the workstation the stick can reach (for example its `.local` name), for the host-change cases.

## Second round: host change, round trips, same-origin paths, cookies, caching

Same setup, with `spike/device-checks/redirect-server2.js`. Unlike the first server, it also listens on the local
bridge address, so containers on that bridge can reach it while it runs. Run it only briefly. The app sent `credentials: "omit"` throughout. The first
run also passed `cache: "no-store"`; the cache run below did not. Hosts as the virtual device sees them: `10.0.2.2`
(the desktop's loopback) and `172.18.0.1` (a local bridge, not the LAN). The app variant for the cache run is
`App-cache.tsx`.

| Case | What reached the server |
|------|-------------------------|
| 302 to another host, same port (GET) | followed; `Authorization` stripped |
| 307 to another host (POST) | followed as POST; `Authorization` stripped; **body forwarded** |
| A to B to A (302, 302) | `Authorization` stripped at B, then **sent again at A**; the POST became a GET at the first hop |
| same-origin 302 to another path | `Authorization` kept (the Fetch rule) |
| `Set-Cookie` on a same-origin 302 | the cookie was **stored and sent** on the next hop and on later requests to that host, despite `credentials: "omit"`. Cookies ignore ports, so another port on the same host received it too |
| 301 fetched twice, no `cache` option | both requests reached the server |
| `Cache-Control: public, max-age=600` 200 fetched twice, no `cache` option | both requests reached the server |

`response.url` was the final URL in every case, and `redirected` was `undefined`. When the chain ended on another path
of the first origin, `response.url` showed that path, so the transport's after-the-fact check catches it. A chain that
ends on exactly the URL asked for would not be caught.

**React Native's fetch rewrites URLs for `cache: "no-store"`.** The whatwg-fetch polyfill appends `_=<time>` to a
GET's query when `cache` is `no-store` or `no-cache`. `response.url` then never equals the URL asked for, so the
transport read every GET as Redirected. The transport no longer passes a `cache` option; instead it sends the request
header `Cache-Control: no-store`, which a standard HTTP cache must honour, and which leaves the URL alone. The run
above saw no fresh-cache hit without the option. It does not rule out a cache that revalidates: the server did not log
`If-None-Match` or `If-Modified-Since`. Heuristic freshness and 308 were not tried. Repeat on a stick before release,
logging the conditional headers.

**Cookies are not isolated** (measured before #52 added the clear). Jellyfin itself uses no cookies, and the client never reads or sets one. But a reverse
proxy in front of Jellyfin may keep its session in a cookie (Authelia, oauth2-proxy, Cloudflare Access and similar).
That cookie is a credential. The native jar keeps it, sends it to every port on that host, and keeps it after sign-out
and after a change of server. A service on another port of the same host can also push a cookie into requests to
Jellyfin. Rule: no credential of this app may ever live in a cookie; cookie-based proxy auth is not isolated on Vega.
Since #52 the app asks the platform to empty the jar on sign-out and when a stored session is refused at launch; whether
that works is the open check below.

## Open: does `fetch` cut a request when its signal aborts? (#143)

The reporter gives each report call an `AbortSignal` and aborts it when its own timeout wins; the fetch transport passes it
on to `fetch` (`fetchTransport.ts`). Whether the Vega `fetch` honours `init.signal` and closes the connection has not been
measured (the same `fetch` ignores `redirect: "manual"`). If it does not, the request runs on under the transport's own
15 s timeout and only the reporter's race ends the wait; nothing else is lost, and no new request starts after the
reporter has given up (that is checked before the request is made). To measure on a stick: send a request to a server
that never answers, abort its signal after a second, and look for the socket closing on the server side.

## Open: does `Networking.clearCookies` empty the jar? (#52)

Sign-out calls `Networking.clearCookies(callback)` (`app/src/session/cookieJar.ts`). It exists in Vega's
`react-native-kepler` (JS wrapper over `NativeNetworkingKepler.clearCookies`); the native side is not in the package
sources and Amazon's docs do not mention it. To measure on a stick: have a synthetic server send `Set-Cookie`, confirm
the next request carries it, sign out, and confirm the next request to that host (any port) does not. Repeat with a
stored session the server refuses at launch (revoke its token on the server, relaunch): the jar is emptied there too. Also note what
the callback reports (true when cookies were removed, false when there were none, on the iOS implementation) and that
it answers within the 5 s deadline. If it does not clear, the limitation in `docs/known-limitations.md` stands as before.

## What the transport contract rests on (#46)

The single source for the measured facts and the limits of the transport contract; code comments and
`docs/known-limitations.md` point here. The contract itself is the doc comment on `ApiClient`
(`packages/jellyfin/src/apiClient.ts`) and on `RawTransport` (`packages/jellyfin/src/rawTransport.ts`).

Two flags, one meaning: `RawTransport.redirectsStripAuthorizationAndAreReported` is the contract (a transport shown to
drop `Authorization` on every cross-origin hop and to report the final URL truthfully); the wiring sets it through
`redirectsStripAuthorizationOnDevice` on `createFetchTransport`, and `app/src/session/client.ts` turns it on in debug
builds only (`__DEV__`).

Measured, on the virtual device only (x86_64, not a stick): `Authorization` dropped on a port change and a host change;
sent again at the last hop of an A to B to A chain. Not measured: a scheme change, an A to B to C chain, a same-origin
hop (kept), other headers (a custom one was kept), the query string. So the flag does not meet its own bar yet.

What rides on the flag (`transportAllows`, `refuses || strips`): token calls, credential-free calls, and the Quick
Connect `Connect` call, whose code travels in the query string and is gated by the flag alone (it says nothing about the
query, a same-origin hop, or `Referer` and `Origin`). Token calls get the cleartext acknowledgement from the client; the
credential-free calls do not (their gate is the caller's). The query-secret allowance rests on two assumptions, neither
measured: a redirect target receives only the URL the redirecting server chose, and the platform does not copy the query
onto a new target.

Body secrets: password sign-in is refused on a transport that cannot refuse redirects, except through the two debug
options (`debugPasswordSignInToEmulatorHost`, `debugPasswordSignInToPrivateIpv4`: `http` only, to `10.0.2.2` or a
private IPv4 literal); Quick Connect likewise, except through `allowBodySecretOverHttpsOnly` (an `https` address plus the
flag above). The debug options skip the requirement that the transport refuse redirects, on purpose; the after-the-fact
check still runs, but a 307/308 can already have forwarded the body to any target. These are accepted residuals for debug
builds only.

Outside the contract: code that calls `fetch` directly (the debug test stream, the debug report to the test machine)
and the player's own network stack.

Release builds make no `ApiClient` call yet: every one is refused with `TransportUnsafe` (sign-in, a stored session, the
library, the reports and even the credential-free calls). This rests on `__DEV__` being false in the release bundle, the
one switch to audit. Only the address probe goes out, and it uses the transport directly. The four options for lifting
this (a native no-follow module that also reports the `Location`, fetch with limited token calls, fetch with password
sign-in over https, or over acknowledged http) trade safety against the http to https limit differently, and the choice is
the owner's; nothing here builds toward one.

## Open: the redirect and transport measurements for release sign-in (#46)

All redirect data above is from the Vega Virtual Device (x86_64), not a Fire TV Stick 4K Select. Release builds cannot
sign in until the owner picks an option and these exist. Run each on a stick against a synthetic server; record only
status, which header names and whether a body arrived, and whether `response.url` equals the URL asked for (plus its
shape: scheme, port, a synthetic path). Never a real host, address, token or password; use synthetic credentials throughout.

- [ ] Repeat the redirect matrix of the first round on the stick (301, 302, 307, 308, GET, POST and DELETE, port, host and
      scheme changes): does the standard `Authorization` header still drop on every cross-origin hop? Record the names
      of every header that arrives (a custom header, such as an `X-Emby-*` one if the app ever sent one, was kept).
- [ ] An https to http downgrade: is the redirect followed, is `Authorization` dropped, is a 307/308 POST body forwarded?
- [ ] http to https on the same host: is it followed, and is the certificate validated on the second hop (use an
      untrusted test certificate)?
- [ ] A same-origin 3xx: the stripping flag does not cover it. Is `Authorization` re-sent to the same origin before the
      app can tell, and does a same-origin 307/308 re-send a POST body (the password or Quick Connect secret)? (The
      call is failed as redirected afterwards, but the request went out.) Also from an `https` start: does the hop go
      out over `http`?
- [ ] A multi-hop A to B to A: does `Authorization` come back at the last hop (it did on the virtual device)? And an
      A to B to C chain ending at a third origin, for a GET and a 307 POST: is it stripped at B and at C, or rebuilt from
      the original request? Record the header names at each hop.
- [ ] Is `response.url` honest on every hop, including a chain that ends on exactly the URL asked for (the transport
      cannot notice that one)?
- [ ] A 401 or a synthetic `user:pass@host` credential in the URL: does the platform inject credentials the app did not
      set?
- [ ] A redirect loop (does the platform stop, after how many hops) and a redirect to a non-http scheme.
- [ ] A system HTTP proxy configured on the stick: does `fetch` use it, and does it see `Authorization`? Record only
      whether the proxy saw it, never the proxy's address.
- [ ] Cookies on followed hops: a cookie set by the synthetic server, then a same-host http to https and an https to
      http hop (is a `Secure` cookie held back?) and a cross-host hop: which of them carry the cookie? Every call goes
      through the same `fetch` and its cookie jar, so test a GET and a 307/308 POST hop to a cross-host or `http`
      target, which can carry both the body and the cookie.
- [ ] A secret in the query string (the Quick Connect `Connect` call carries its code there; `api_key` is the other
      use): does a followed hop (same-origin 3xx, scheme change) re-send the original query to the target, or add a
      `Referer` or `Origin` header? Does the platform or a system proxy log full URLs? Use a synthetic value and record
      only whether it appeared, never a real one.
- [ ] For a plain 200 with no redirect: is `response.url` present and the same form as the requested URL (default
      port, path, percent-encoding, an uppercase host, an IPv6 host)? The app reads any difference as a redirect and fails the connection. Also: does the platform set
      `response.redirected` or `type` on a followed redirect (the first round saw `redirected` as `undefined`)?
- [ ] The player's own network stack (Shaka, the media pipeline) and any image fetch: does it follow a redirect on a
      media URL, and does it carry a secret in the query (`api_key`) or a cookie to the target? These are outside
      `ApiClient`'s contract.
- [ ] 301 and 308 caching, logging `If-None-Match` and `If-Modified-Since` at the server (heuristic freshness and 308
      were not tried).
- [ ] Does `fetch` honour `Accept-Encoding: identity`? The transport's body-size cap depends on it
      (`fetchTransport.ts` marks it "to be measured").
- [ ] Whether a native no-follow transport is feasible (a Vega native module with redirects off and the app's TLS
      trust): the spike note does not exist yet. Needed only if the owner picks that option.

The owner's choice of option is on the issue; nothing here is built toward any option until it is made.

## Open: the crypto-file session store on a stick (#60, `docs/design/secret-store.md` §4b)

The native keystore failed here with `NotSupportedError`; the second backend (keplercrypto AES-256-GCM, key and blob in
`/data`) has been tested off the device only, with fakes. Phil's go is given; **synthetic test server only, Quick Connect
sign-in only, no credential through any agent**. One session, in this order:

1. `new Crypto().getRandom(16)`: 16 integers 0..255; run it on two launches and compare (they must differ). This also settles
   the PIN note's salt source, whose earlier statement checked the module and not this method.
2. `makeSymmetricKeyBuilder()` with `bits = 256`, `exportable = true`, `buildGenerated()`, `exportRaw()`: 32 bytes.
3. The GCM builder: `ivSize` is 12; `additionalData` and `tagLength = 128` are accepted; `encrypt` returns the ciphertext
   **with** the 16-byte tag appended; a flipped byte makes `decrypt` throw, and so does a changed `additionalData`.
4. The file system: `writeStringToFile('/data/...', text, 'UTF-8')` creates a file and replaces one (does it truncate?);
   `exists` is false for a missing file; `readFileAsString` of a missing file rejects; `removeFile` removes.
5. The app: a Quick Connect sign-in is kept (two files `.a`/`.b` under `/data`, neither readable as the token), survives a
   force-stop and a restart, and survives a sideloaded update (`/data` persists across upgrades, per the docs).
6. A sign-out revokes the token on the server and leaves no `.a`/`.b` file; a sign-out with the server unreachable still
   wipes them.
7. An http server address (the cleartext yes) is signed in but nothing appears under `/data`.
8. Record the times of `available()` (the first call of every launch: it decides which backend is used), one save and one
   load (they run at sign-in and at launch). They bear on `NATIVE_TIMEOUT_MS` and the restore deadline.

## Open: sequence mode with fragmented MP4 (#164 B3)

Amazon recommends Shaka's HLS sequence mode (`manifest.hls.sequenceMode`) for MPEG-2 TS segments. The app asks the server
for fragmented MP4 only (`SegmentContainer=mp4`, `serverPlayback.ts`, pinned by `serverPlayback.test.ts`), so
`SHAKA_CONFIG` keeps it off (`shakaEngine.ts`). That is the configuration the player spike measured playing on the virtual
device; it has not been measured on a Fire TV stick. To check on a stick: play a few channels, flip quickly, and watch for
audio and video drifting apart, a stalled start, or a picture that never starts. If any shows, try sequence mode on
(change `SHAKA_CONFIG` and `shakaEngine.test.ts`) and compare. Nothing here asks for MPEG-TS.

