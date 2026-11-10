// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { AccessToken, ClientIdentity } from "@stationbreak/core";

/**
 * The one `Authorization: MediaBrowser ...` header (R10). Ported from the reference's `AuthHeaderBuilder.kt`: every
 * value is percent-encoded as UTF-8 bytes with only the RFC 3986 unreserved characters left alone, so a device name
 * can't add a field, close its quotes or carry a control character. Jellyfin decodes the values.
 */

const HEX = "0123456789ABCDEF";

/** A-Z a-z 0-9 - . _ ~ */
function isUnreserved(byte: number): boolean {
  return (
    (byte >= 0x41 && byte <= 0x5a) || // A-Z
    (byte >= 0x61 && byte <= 0x7a) || // a-z
    (byte >= 0x30 && byte <= 0x39) || // 0-9
    byte === 0x2d || // '-'
    byte === 0x2e || // '.'
    byte === 0x5f || // '_'
    byte === 0x7e // '~'
  );
}

/** [value]'s UTF-8 bytes, percent-encoded, unreserved bytes left as they are. */
function encodeValue(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let out = "";
  for (let index = 0; index < bytes.length; index++) {
    const byte = bytes[index];
    if (isUnreserved(byte)) {
      out += String.fromCharCode(byte);
    } else {
      out += `%${HEX[byte >> 4]}${HEX[byte & 0x0f]}`;
    }
  }
  return out;
}

/** The `Authorization` value for a call by [deviceId] with [token], or without one when [token] is null. */
export function buildAuthHeader(
  identity: ClientIdentity,
  deviceId: string,
  token: AccessToken | null,
): string {
  let header = "MediaBrowser ";
  header += `Client="${encodeValue(identity.clientName)}"`;
  header += `, Device="${encodeValue(identity.deviceName)}"`;
  header += `, DeviceId="${encodeValue(deviceId)}"`;
  header += `, Version="${encodeValue(identity.appVersion)}"`;
  if (token !== null) {
    header += `, Token="${encodeValue(token.reveal())}"`;
  }
  return header;
}
