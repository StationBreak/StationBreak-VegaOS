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

## A bare address falls back to http on the stick's code-less failure (issues #270 and #98)

An address typed without a scheme is probed over `https` first, then over `http` (the reference's `SchemeResolver`), and the reference lets `http`
be tried only when `https` was refused, the network was unreachable, or the server answered the TLS hello in plain text. The reference's HTTP stack
names those causes. The fetch of Vega's runtime does not: on the Fire TV stick it rejects with one `TypeError("Network request failed")` and no
code (stick run of main ba005b90, issue #270). The transport reports a failure with no code at all as "unnamed", and only that lets `http` be
tried (`allowsHttpFallback`). The rest of this paragraph applies only to runtimes that expose codes: there, a failure with a code this port does
not recognise ("other"), every failure the transport can name (a certificate problem, a failed handshake, a timeout, a DNS failure) and any
status the server answered stay final. On the stick none of those carries a code, so a reset, a revoked or untrusted certificate, a DNS failure
and a refused connection all fall back alike; only an abort (a named `AbortError`: the app's own timeout or the caller's cancel), a status the
server answered, and a failure after the server answered (a body that breaks mid-read: "other") stay final there. How the stick reports its own
network timeout is unmeasured. An explicit scheme is never probed the other way, and `https//host` (a dropped colon) is refused as an invalid
address.

What the widening costs, plainly: on the stick, an active attacker (or a bad certificate) who makes the https attempt fail can now send a
bare-host user to the cleartext prompt. Before this change no failure on the stick could reach http. The guards that remain:

- The user's yes to an unencrypted connection, which names the host, comes before any password, token or Quick Connect secret is sent. That yes is
  the guard; everything below only limits what the probe can do.
- Re-sign-in: a server that answered over https is remembered as `https://host`, so a re-sign-in types an explicit scheme and is never probed the
  other way. A server first reached through the fallback is remembered as a bare host: it goes through the fallback again and needs its yes again.
- The http probe carries no credential this app holds (GET, an Accept header, no body); its answer must land on the same host
  (`addressOfFinalUrl`); an http session is never stored.
- Cookies: Vega's platform cookie jar sends stored cookies despite `credentials: "omit"`, to every port of the host (see the redirect section and
  issue #52). `SessionService` empties the jar before a bare address is probed (sign-in and Quick Connect) when no session is held, so a proxy
  login cookie is not sent to the http probe. Residual: emptying is best effort (the platform's `clearCookies` is unmeasured,
  `docs/spikes/vega-device-checks.md`). A second sign-in while a session is held is refused at the hold, so the jar of a held session is left
  alone; whether the UI can reach sign-in while one is held was not established. Do not call the probe credential-free without that qualification.

The measured failure is "a TypeError with no code": nothing distinguishes the causes from JavaScript, so no marker table can recognise a plain-http
answer (the part of #98 that asked for one).

## Sign-in follows redirects, and the origin is checked afterwards (issue #46)

On Vega the app's `fetch` follows every redirect itself, ignores `redirect: "manual"`, and tells the app only the final
URL (`response.url`), never the `Location` it was sent to. Nothing can be refused before it is sent. What the app does
instead, on every platform call that carries a password, a Quick Connect secret or a token:

- It checks the answer's final URL against the origin the call was sent to (scheme, host, port; a change of path inside
  the origin is fine: a same-origin redirect to a different path is accepted by design). On any other origin, on a missing URL, on an `X-Request-URL` header, or on `redirected: true` ending
  on the very URL asked for, the reply is discarded, the call fails as `Redirected`, and the token's saved binding is
  forgotten, so the next call verifies the server again. A `Redirected` POST or DELETE has an unknown outcome and is never
  retried.
- Password and Quick Connect sign-in work over `https`, and over `http` after the user's one-time yes to an unencrypted
  connection (nothing is sent before it). The token travels only in the standard `Authorization` header, never in a query
  or body. A session obtained over `http` is never stored.
- Adding a server sends one credential-free `GET /System/Info/Public` and keeps the address it lands on only when that is the
  SAME host, so a server behind an http to https redirect, or one with Jellyfin's "Require HTTPS" on, connects and its final
  address (scheme, port, subpath) is saved. A landing on another host, or one that would move `https` to `http`, is
  refused: type the new address instead. (A hop never changes the host, because nothing authenticates the hops in between.)
  Accepted residuals: an https same-host landing may use any port (it needs a valid certificate for the host); a
  single-label host with a trailing dot can never be confirmed on a following transport (and a trailing-dot host is
  refused when typed); a landed subpath may contain `@`.

What this does NOT do (accepted residuals, decided by the owner):

- There is no sign-in opt-in: any strip-and-report following transport sends the password or Quick Connect secret on the exact sign-in routes, so the transport's capability claim is the single gate (only `createFetchTransport` sets it in production).
- The check is after the fact. A same-origin 3xx re-sends `Authorization` to the same server before the call is judged. A
  307 or 308 on a sign-in POST can forward its body, the password or Quick Connect secret included, to any origin before
  the check runs; the check stops the reply being used, not the secret being sent. The stick results reported on issue #46 say that
  `Authorization` is stripped on a cross-origin hop and that custom headers, 307/308 bodies and cookies are forwarded.
  Stated plainly: the 2026-11-22 stick measurement (issue #46 comment) showed that a 307 or 308 answer to a POST keeps the
  POST and forwards the body to a cross-origin target. So a sign-in's password or Quick Connect body CAN reach the redirect
  target before the reply is discarded. The origin check does not prevent that; it only stops the reply being used.
- A chain that goes to another origin and comes back to exactly the URL asked for (A to B to A) is caught only where the
  platform sets `response.redirected`, which is unmeasured on a stick.
- The probe sends no `Authorization` and no secret, but the platform's cookie jar may attach a cookie to it and to a
  followed hop (see the cookie section above).
- Whether an https to http downgrade hop drops `Authorization` is unmeasured; the origin check fails that call afterwards.

For reviewers: what is measured, what the transport contract protects and what it does not are in one place,
`docs/spikes/vega-device-checks.md`, "What the transport contract rests on (#46)", with the device-check script for the
final design.
