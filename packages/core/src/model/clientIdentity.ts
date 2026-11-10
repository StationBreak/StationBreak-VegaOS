// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/**
 * What the app tells a media server about itself: the client name, this device's name and the app version. The
 * adapter puts them in the `Authorization` header of every request after the probe. Not secrets, but the device name
 * is user-chosen text, so the adapter percent-encodes it.
 */
export interface ClientIdentity {
  readonly clientName: string;
  readonly deviceName: string;
  readonly appVersion: string;
}

/** A [ClientIdentity] from its three parts (the Kotlin constructor, which has no `require`). */
export function clientIdentity(
  clientName: string,
  deviceName: string,
  appVersion: string,
): ClientIdentity {
  return { clientName, deviceName, appVersion };
}
