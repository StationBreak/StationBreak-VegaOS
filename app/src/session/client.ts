import { clientIdentity, type DeviceIdProvider } from "@stationbreak/core";
import {
  createFetchTransport,
  JellyfinMediaServer,
  type JellyfinMediaServerOptions,
  type RawTransport,
} from "@stationbreak/jellyfin";

// The wiring of the Jellyfin client for this app: the transport, who the app says it is, and the device id.

// The one app version the Jellyfin client reports. It must equal the manifest's `version` and `package.json`'s (versions.test.ts pins it).
export const APP_VERSION = "0.1.0";

export const CLIENT_IDENTITY = clientIdentity(
  "StationBreak",
  "Vega TV",
  APP_VERSION,
);

/**
 * The build-time switch for the debug-only parts of the app (the sign-in preset, the synthetic stream): the bundler's
 * `__DEV__`, which Metro sets from the build type, so in a release bundle this is the literal `false`. The client's
 * sign-in rules do NOT depend on it: password and Quick Connect sign-in work the same in both builds (issue #46).
 */
export const DEBUG_BUILD: boolean = __DEV__;

/**
 * The transport over the platform's `fetch`, with the two redirect flags the package asks the wiring to set after a
 * device test.
 *
 * - `redirectsRefusedOnDevice` stays FALSE. Vega's `fetch` follows redirects and ignores `redirect: "manual"`
 *   (docs/spikes/vega-device-checks.md), so nothing can be refused before it is sent. The safeguard is the check after
 *   the call: every sign-in and token call compares the answer's final URL with the origin it was sent to and, on any
 *   other origin, discards the answer, forgets the token's binding and fails (`Redirected`; `ApiClient`).
 * - `redirectsStripAuthorizationOnDevice` is TRUE in every build, on the strength of the Fire TV stick measurements in
 *   issue #46 (a cross-origin hop loses `Authorization`; `response.url` is the final URL). It lets token calls and the
 *   credential-free calls go, and, with `allowSignInOverFollowingTransport` below, both sign-ins.
 *   What it does NOT promise: redirects are noticed only afterwards, so a SAME-origin 3xx re-sends `Authorization` to the
 *   same server, and a 307 or 308 on a sign-in POST can forward the body, secret included, before the origin check can
 *   run. That is the accepted residual of issue #46 (docs/known-limitations.md).
 */
export function createAppTransport(
  fetchImpl: typeof fetch = globalThis.fetch,
): RawTransport {
  return createFetchTransport(fetchImpl, {
    redirectsRefusedOnDevice: false,
    redirectsStripAuthorizationOnDevice: true,
  });
}

/**
 * What the client is told in every build: both sign-ins (password and Quick Connect, `https` or `http`) may go through the
 * following transport, because every answer's origin is checked. `http` still needs the user's yes to an unencrypted
 * connection (`SessionService`).
 */
export const CLIENT_OPTIONS: JellyfinMediaServerOptions = {
  allowSignInOverFollowingTransport: true,
};

/** The client, with the device ID provider the composition root hands it (`composition.ts`: kept on the device). */
export function createMediaServer(
  transport: RawTransport | undefined,
  deviceIds: DeviceIdProvider,
): JellyfinMediaServer {
  return new JellyfinMediaServer(
    transport ?? createAppTransport(),
    deviceIds,
    CLIENT_IDENTITY,
    CLIENT_OPTIONS,
  );
}
