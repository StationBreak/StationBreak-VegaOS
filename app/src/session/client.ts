import { clientIdentity, type DeviceIdProvider } from "@stationbreak/core";
import {
  createFetchTransport,
  JellyfinMediaServer,
  type JellyfinMediaServerOptions,
  type RawTransport,
} from "@stationbreak/jellyfin";

// The wiring of the Jellyfin client for this app: the transport, who the app says it is, and the device id.

export const APP_VERSION = "0.0.1";

export const CLIENT_IDENTITY = clientIdentity(
  "StationBreak",
  "Vega TV",
  APP_VERSION,
);

/**
 * The ONE build-time switch for the debug-only sign-in allowances (issue #46). It is the bundler's `__DEV__`, which
 * Metro sets from the build type: `react-native build-vega --build-type Debug` bundles with `dev: true` and Release
 * with `dev: false` (the Vega CLI platform's `common/bundle.js`), so in a release bundle this is the literal `false`.
 * Nothing else in the app turns an allowance on; `client.test.ts` fails if another source file names one.
 */
export const DEBUG_BUILD: boolean = __DEV__;

/**
 * What the debug build adds to the client, and what a release build does not (an empty object: not a `false`, nothing
 * set). Both are justified by the Vega Virtual Device measurements in `docs/spikes/vega-device-checks.md`, NOT by a
 * Fire TV stick: stick measurements are still owed (issue #46).
 *
 * - `allowBodySecretOverHttpsOnly`: Quick Connect sign-in over `https` through the platform's `fetch`, which follows
 *   redirects, on the strength of the virtual device dropping `Authorization` on a port change and a host change (not a scheme change;
 *   on an A to B to A chain it was sent again at the last hop). A
 *   followed redirect could still carry the body; that residual is accepted for debug builds only.
 * - `debugPasswordSignInToEmulatorHost`: password sign-in over `http` to the literal host `10.0.2.2` only, where the
 *   virtual device reaches a throwaway test server (synthetic media, generated throwaway credentials).
 * - `debugPasswordSignInToPrivateIpv4`: the same, to any private IPv4 literal (not loopback), so a debug build on a real
 *   Fire TV stick can reach a throwaway test server on the LAN. Owner go-ahead 2026-11-12, mirroring the Roku rule.
 */
export function debugClientOptions(
  debugBuild: boolean,
): JellyfinMediaServerOptions {
  return debugBuild
    ? {
        allowBodySecretOverHttpsOnly: true,
        debugPasswordSignInToEmulatorHost: true,
        debugPasswordSignInToPrivateIpv4: true,
      }
    : {};
}

/**
 * The transport over the platform's `fetch`, with the two redirect flags the package asks the wiring to set after a
 * device test.
 *
 * - `redirectsRefusedOnDevice` stays FALSE. Vega's `fetch` follows redirects and ignores `redirect: "manual"`
 *   (docs/spikes/vega-device-checks.md), so a password sign-in is refused by the client (`TransportUnsafe`) until a
 *   transport that can refuse a redirect exists (issues #46, #47). Do not set it to get past that. A debug build gets
 *   password sign-in to `10.0.2.2` and private IPv4 literals through `debugClientOptions`, not through this flag.
 * - `redirectsStripAuthorizationOnDevice` is true ONLY in a debug build (`debugBuild`, default `DEBUG_BUILD`), on the
 *   strength of the virtual-device spike: on the Vega Virtual Device (SDK 2.0.13986, x86_64) a port change and a host
 *   change dropped the standard `Authorization` header (an A to B to A chain sent it again at the last hop; a scheme
 *   change and an A to B to C chain were not run), and `response.url` was the final URL. That is the emulator,
 *   not a Fire TV stick. RELEASE BLOCKER: a release build keeps it false, so it cannot make token calls (nothing can
 *   sign in there anyway), until the stick measurements listed in issue #46 exist. Do not set it for a release build
 *   before then. It lets token calls (libraries, items), credential-free calls and the Quick Connect `Connect` call (its code is
 *   in the query; see docs/known-limitations.md) go; it never lets a password or Quick Connect secret in a body go.
 *   What it does NOT promise: the transport follows redirects and they are noticed only afterwards, so a SAME-origin
 *   3xx re-sends `Authorization` to the same server before the call is failed as redirected. Only the cross-origin
 *   drop was measured. That is part of the same release blocker (#46).
 */
export function createAppTransport(
  fetchImpl: typeof fetch = globalThis.fetch,
  debugBuild: boolean = DEBUG_BUILD,
): RawTransport {
  return createFetchTransport(fetchImpl, {
    redirectsRefusedOnDevice: false,
    redirectsStripAuthorizationOnDevice: debugBuild,
  });
}

/** The client, with the device ID provider the composition root hands it (`composition.ts`: kept on the device). */
export function createMediaServer(
  transport: RawTransport | undefined,
  deviceIds: DeviceIdProvider,
  debugBuild: boolean = DEBUG_BUILD,
): JellyfinMediaServer {
  return new JellyfinMediaServer(
    transport ?? createAppTransport(undefined, debugBuild),
    deviceIds,
    CLIENT_IDENTITY,
    debugClientOptions(debugBuild),
  );
}
