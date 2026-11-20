# Known limitations

## Cookies are shared and cannot be read or switched off (issue #52)

On Vega the app's network calls go through a native cookie jar. The app cannot read it or
stop it from sending cookies: `credentials: "omit"` is ignored, and so is an empty or overriding `Cookie`
header. This was measured on the Vega Virtual Device (`docs/spikes/vega-device-checks.md`).

What the app does: on every sign-out (which is also how a change of server happens) it calls React Native's
`Networking.clearCookies`, which Vega's `react-native-kepler` ships. That API is not in Amazon's docs, and whether
the native side really empties the jar has not been measured on a device. Treat it as best effort until the check in
`docs/spikes/vega-device-checks.md` has been run.

Jellyfin itself uses no cookies, and StationBreak never reads or sets one. So a plain Jellyfin server
is not affected.

It matters only when a reverse proxy in front of Jellyfin keeps its own login in a cookie, for
example Authelia, oauth2-proxy or Cloudflare Access. That cookie stays in the jar after sign-out and
after switching servers (if the clear call does not work), and is sent to every port on that host.

What a user can do: end the proxy session from the proxy's side (for example, sign out of it elsewhere)
before handing the device to someone else. Whether Vega's device settings can clear one app's data
has not been checked.

Rule for contributors: no credential of this app may ever live in a cookie.

The owner decided on 2026-11-12 to accept and document this. The clear call on sign-out was added later (#52).

The jar is emptied on a sign-out (after the token revoke has settled, so a proxy can still let the revoke through) and
when the server refuses a stored session at launch. It is not emptied on a sign-in (a proxy login may be needed to
reach the server) nor on closing the app (the stored session stays for the next launch; one that was never stored is
revoked without it).

Three races remain that the app cannot close:

- A sign-out that is not awaited may empty the jar late: after the revoke settles (bounded by the request timeout)
  plus up to 5 s. A new sign-in in that window may already have received a proxy cookie, and the clear removes it. The
  clear is kept on purpose: the other choice would let the signed-out user's proxy cookie reach the next user.
- The clear at launch is not waited for either, so a sign-in in its first 5 s can lose a proxy cookie the same way.
- A response that was still in flight when the jar was emptied may set a cookie afterwards.

Why a refused stored session empties the jar: a refused token is the same end of a session as a sign-out, and a session
that expires while the app runs already goes through sign-out (so it already empties the jar). Be clear about the
evidence: an expired token (401) came through the proxy, so the proxy cookie was most likely still valid, and emptying
it costs a proxy re-login that the app has no screen for; the user signs in to the proxy elsewhere first. A token
refused because another server now answers at that address (`ServerMismatch`) is the case that most needs the clear.
The app does not tell the two apart here: it chose not leaving a proxy credential behind over that availability cost.
This is a decision for the owner to confirm; revisit it when the device check has been run.

## A server behind an http to https redirect fails to connect (issue #46)

On Vega the app's `fetch` follows every redirect itself and tells the app only the final answer, never the `Location` it
was sent to. So the app cannot adopt a redirect the way the reference app does (a typed `http` address that redirects
to `https`). It reads the final URL instead: any answer whose URL is missing, differs from the one asked for (another
address or path, an explicit default port, a normalised path), carries `redirected: true`, or has an `X-Request-URL`
header, is reported as "redirected" and the connection fails. That is intended: the app would otherwise have to trust a
hop it cannot see.

What a user can do: type the server's final `https` address.

This is a safety net, not a safety guarantee. The app notices a redirect only afterwards, so the platform has already
sent the follow-up request when the connection is failed (for a sign-in POST a 307/308 forwards its body; the probe is a
GET and has none). A chain that ends on exactly the URL asked for is not noticed at all, and the check rests on
`response.url` being honest, which has been measured on the virtual device only. The probe sends no `Authorization`
header and no secret the app sets, but the platform's cookie jar may attach a cookie to it (see the cookie section
above), and a followed hop can carry that cookie before the failure is reported.

For reviewers: what protects a secret is the transport contract in the doc comment on `ApiClient`
(`packages/jellyfin/src/apiClient.ts`), not this note, and it has limits.

- Token calls and credential-free calls rest on one wiring flag, `redirectsStripAuthorizationOnDevice`. It is true only
  in debug builds, on virtual-device data that covers the standard `Authorization` header on a port change and a host
  change (stripped at the other host), and an A to B to A chain (stripped at B, then sent again at the last hop, the
  origin the token belongs to), and nothing else: not a scheme change, not a chain ending at a third origin (A to B to C), not a
  same-origin hop (which re-sends it), not other headers (a custom one was kept), not the query string. With it set,
  those calls go out over a transport that follows redirects, to `http` addresses too. Token calls get the cleartext
  acknowledgement check from the client; the credential-free calls do not (their gate is the caller's).
- Password sign-in is refused on a transport that cannot refuse redirects, except through the two debug options
  (`debugPasswordSignInToEmulatorHost`, `debugPasswordSignInToPrivateIpv4`): `http` only, to `10.0.2.2` or a private
  IPv4 literal. They skip the requirement that the transport refuse redirects, on purpose; the after-the-fact check still runs, but a
  307/308 can already have forwarded the password body to any target.
- Quick Connect sign-in is refused likewise, except through `allowBodySecretOverHttpsOnly`: an `https` address plus the
  strip flag above. A followed 307/308 can still forward its body.
- The Quick Connect `Connect` call carries its code in the query string. The contract gates it only by the strip flag,
  which says nothing about the query, a same-origin hop, or `Referer` and `Origin`. It is on the stick checklist
  (`docs/spikes/vega-device-checks.md`).
- The contract covers the `ApiClient`. Code that calls `fetch` directly (the debug test stream, the debug report to the
  test machine) and the player's own network stack are outside it.

Release builds make no `ApiClient` call yet (this rests on `__DEV__` being false in the release bundle, the one switch
to audit): every one is refused with `TransportUnsafe` (they cannot sign in, and a
stored session, the library, the reports and even the credential-free calls are refused). Only the address probe goes
out, and it uses the transport directly. The choice of how to sign in on Vega is the owner's (issue #46). A native
transport that refuses redirects and reports the `Location` it refused would lift the http to https limit; none
exists, and one that only refuses would still fail that case.
