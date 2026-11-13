Add ONE new debug-only option. Use search/replace edits. Edit only:
packages/jellyfin/src/apiClient.ts, packages/jellyfin/src/jellyfinMediaServer.ts, packages/jellyfin/src/__tests__/apiClientContract.test.ts.
Do not change or remove `debugPasswordSignInToEmulatorHost` or its tests.

1. apiClient.ts
   a. Below `const EMULATOR_HOST = "10.0.2.2";` add an exported pure function:

      /**
       * Whether `host` is a private or loopback IPv4 literal, written exactly in canonical dotted-quad form: four decimal
       * parts 0-255, no leading zeros (except "0" itself), nothing else. Ranges: 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16,
       * 127.0.0.0/8. Hostnames, IPv6 and any other spelling are false.
       */
      export function isPrivateIpv4Literal(host: string): boolean {
        const m = /^(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})$/.exec(host);
        if (m === null) return false;
        const p = m.slice(1).map(Number);
        if (p.some((n) => n > 255)) return false;
        return p[0] === 10 || p[0] === 127 || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168);
      }

   b. In `ApiClientOptions`, right after `readonly debugPasswordSignInToEmulatorHost?: boolean;`, add:

      /**
       * DEBUG BUILDS ONLY, never a production setting (issue #46). Default false. Like
       * [debugPasswordSignInToEmulatorHost], but the host may be any private or loopback IPv4 literal
       * ([isPrivateIpv4Literal]), so a debug build on a real device can sign in to a throwaway test server on the LAN.
       * Same accepted residual: a 307/308 from that server forwards the password body; synthetic media and throwaway
       * credentials only. Same rules otherwise: only the password sign-in call, only `http`, checked on the typed and
       * the resolved address.
       */
      readonly debugPasswordSignInToPrivateIpv4?: boolean;

   c. In `transportAllows`, the password branch currently returns
        refuses || (this.options.debugPasswordSignInToEmulatorHost === true && isPasswordSignIn(endpoint) && address.scheme === "Http" && address.host === EMULATOR_HOST)
      Add a third alternative:
        || (this.options.debugPasswordSignInToPrivateIpv4 === true && isPasswordSignIn(endpoint) && address.scheme === "Http" && isPrivateIpv4Literal(address.host))

2. jellyfinMediaServer.ts: wherever `debugPasswordSignInToEmulatorHost` is declared in the options type and passed through to the API client, add `debugPasswordSignInToPrivateIpv4` the same way, with a one-line doc comment: `DEBUG BUILDS ONLY (issue #46), default false: see ApiClientOptions.debugPasswordSignInToPrivateIpv4.`

3. apiClientContract.test.ts: after the whole `describe("debugPasswordSignInToEmulatorHost", ...)` block, add `describe("debugPasswordSignInToPrivateIpv4", ...)` using the same helpers (`client`, `Recording`, `run`, `serverAddress`, `passwordSignInEndpoint`, `typed` if reachable, else build addresses with `serverAddress`). Import `isPrivateIpv4Literal` from "../apiClient". Tests:
   - off by default (undefined, {}, false): http 192.168.1.20 password sign-in -> "TransportUnsafe", 0 requests (with `new Recording(false, true)`).
   - on: http 10.1.2.3, 172.16.0.5, 172.31.255.255, 192.168.1.20, 127.0.0.1, any port -> signInAllowed true, run "ok", 1 request.
   - on: refused (signInAllowed false, run "TransportUnsafe", 0 requests): https 192.168.1.20; http 172.15.0.1, 172.32.0.1, 192.169.0.1, 11.0.0.1, 8.8.8.8, 192.0.2.20, "localhost", "nas.local", "::1", "::ffff:192.168.1.20", "192.168.1.20.example".
   - on: a Quick Connect sign-in and token calls are unaffected: `api.signInAllowed(serverAddress("Http","192.168.1.20",8096), "quickConnect")` is false with `new Recording(false, true)`.
   - isPrivateIpv4Literal: true for "10.0.0.0","10.255.255.255","127.0.0.1","172.16.0.0","172.31.0.1","192.168.0.1"; false for "010.0.0.1","10.0.0.01","10.0.0","10.0.0.0.0","256.1.1.1","10.0.0.256","0xa.0.0.1","192.168.1.1 ","+10.0.0.1","172.15.255.255","172.32.0.0","".
Use only synthetic documentation addresses as above. Match the file's existing style.
