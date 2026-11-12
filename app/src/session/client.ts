import {
  clientIdentity,
  StoredDeviceIdProvider,
  type DeviceIdProvider,
} from "@stationbreak/core";
import { InMemorySecretStore } from "@stationbreak/core/src/ports/secretStore";
import {
  createFetchTransport,
  JellyfinMediaServer,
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
 * The transport over the platform's `fetch`, with the two redirect flags the package asks the wiring to set after a
 * device test.
 *
 * - `redirectsRefusedOnDevice` stays FALSE. Vega's `fetch` follows redirects and ignores `redirect: "manual"`
 *   (docs/spikes/vega-device-checks.md), so a password sign-in is refused by the client (`TransportUnsafe`) until a
 *   transport that can refuse a redirect exists (issues #46, #47). Do not set it to get past that.
 * - `redirectsStripAuthorizationOnDevice` is true on the strength of that spike: on the Vega Virtual Device (SDK
 *   2.0.13986, x86_64) every cross-origin redirect dropped the standard `Authorization` header, and `response.url`
 *   was the final URL. That is the emulator, not a Fire TV stick: repeat the redirect checks on a stick before a
 *   release, and set this to false if they differ. It only lets token calls (libraries, items) go; it never lets a
 *   password or Quick Connect secret in a body go.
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
 * One random device id for this run, held in memory: the same provider the package uses, over a store that keeps
 * nothing past the process (issue #60 decides what does). Until then each launch is a new device to the server.
 */
export function memoryDeviceIds(): DeviceIdProvider {
  return new StoredDeviceIdProvider(new InMemorySecretStore());
}

export function createMediaServer(
  transport: RawTransport = createAppTransport(),
  deviceIds: DeviceIdProvider = memoryDeviceIds(),
): JellyfinMediaServer {
  return new JellyfinMediaServer(transport, deviceIds, CLIENT_IDENTITY);
}
