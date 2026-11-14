import { isPrivateIpv4Literal } from "@stationbreak/jellyfin";

// Debug builds only: a sign-in preset for a throwaway test server (synthetic media, generated credentials), so a device test
// signs in without anyone typing a password (docs/debug-signin.md). The raw value comes from `debugPreset.local.ts`, which is
// git-ignored and written by `app/scripts/debug-preset.js` from the throwaway server's credentials.env; that script also
// empties it before every release build. This function is the second gate: outside a debug build, or for anything but
// plain http to a private IPv4 literal (the same hosts the debug password sign-in allows), there is no preset.
//
// The preset only fills the fields. The person or test still presses sign-in and gives the plain-http yes; nothing here
// skips a confirmation. No part of it is logged or shown (the password field stays masked).

export interface DebugPreset {
  readonly address: string;
  readonly username: string;
  readonly password: string;
}

const MAX_USERNAME = 128;
const MAX_PASSWORD = 256;

function isPrintableAscii(text: string, max: number): boolean {
  return text.length > 0 && text.length <= max && /^[\x20-\x7e]+$/.test(text);
}

/** `http://<private IPv4>[:port]` with an optional trailing slash, and nothing else. */
export function isPresetAddress(address: string): boolean {
  const m = /^http:\/\/([0-9.]+)(?::([0-9]{1,5}))?\/?$/.exec(address);
  if (m === null) return false;
  if (m[2] !== undefined) {
    const port = Number(m[2]);
    if (port < 1 || port > 65535 || String(port) !== m[2]) return false;
  }
  return isPrivateIpv4Literal(m[1]);
}

export function debugPresetOf(
  raw: unknown,
  debugBuild: boolean,
): DebugPreset | null {
  if (!debugBuild) return null;
  if (typeof raw !== "object" || raw === null) return null;
  const { address, username, password } = raw as Record<string, unknown>;
  if (
    typeof address !== "string" ||
    typeof username !== "string" ||
    typeof password !== "string"
  ) {
    return null;
  }
  if (!isPresetAddress(address)) return null;
  if (!isPrintableAscii(username, MAX_USERNAME)) return null;
  if (!isPrintableAscii(password, MAX_PASSWORD)) return null;
  return { address, username, password };
}

/**
 * The password field after an attempt: the preset's password only when the plain-http yes was just asked for, for the
 * preset's own address and user; "" otherwise (a failure included, so a wrong preset is not sent again by itself).
 */
export function presetRefill(
  preset: DebugPreset | null,
  yesAsked: boolean,
  address: string,
  username: string,
): string {
  if (preset === null || !yesAsked) return "";
  if (address !== preset.address || username !== preset.username) return "";
  return preset.password;
}
