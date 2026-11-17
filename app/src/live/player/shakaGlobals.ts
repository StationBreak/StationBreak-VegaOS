import {
  HTMLMediaElement,
  MediaSource,
  TextDecoder,
  VTTCue,
  WebCrypto,
  decodingInfo,
  requestMediaKeySystemAccess,
} from "@amazon-devices/react-native-w3cmedia";
import { decode as decodeBase64 } from "base-64";

// The browser globals Shaka Player looks for, filled from the platform's W3C media package. Shaka is written for a web
// page; on Vega there is no DOM, so the app points the names Shaka reads (window.MediaSource, document.createElement,
// navigator.mediaCapabilities, ...) at the platform's implementations before Shaka is first used. This is the job of
// the polyfill files in Amazon's Shaka package for Vega; the app does it here instead (src/vendor/shaka/VENDOR.md).
// Nothing here logs, and `window.console` is deliberately not set (Shaka's console sinks are removed from the build).

/** The video element Shaka attaches to; Shaka's `document.createElement("video")` must hand back the app's player. */
let mediaElement: unknown = null;

/** Sets the player a "video" element stands for. Called with the player before a Shaka player is made, and null after. */
export function setShakaMediaElement(player: unknown): void {
  mediaElement = player;
}

/**
 * Lets go of `player` as the video element, if it still is the one: a slow teardown of an old tune must not clear the
 * element the next tune has set meanwhile.
 */
export function releaseShakaMediaElement(player: unknown): void {
  if (mediaElement === player) mediaElement = null;
}

/**
 * What `document.createElement(tag)` answers. Only "video" is the player; any other tag (Shaka also makes "source",
 * "track", "div" and "span" elements and sets their `src` and text) gets a fresh, inert object, so Shaka's settings on
 * one of those are not the player's. (In src= mode Shaka appends a "track" to the player; the app uses MSE mode and
 * no text tracks from a URI, see VENDOR.md.)
 */
function createElement(tag: string): unknown {
  if (String(tag).toLowerCase() === "video") return mediaElement;
  return { tagName: String(tag).toUpperCase(), style: {} };
}

/** What `document.getElementsByTagName(tag)` answers: a list, holding the player for "video" when there is one. */
function getElementsByTagName(tag: string): unknown[] {
  return String(tag).toLowerCase() === "video" && mediaElement !== null
    ? [mediaElement]
    : [];
}

let installed = false;

/** Installs the globals once; later calls do nothing. */
export function installShakaGlobals(): void {
  if (installed) return;
  // React Native's `window` is the global object (Libraries/Core/setUpGlobals.js), so every name set here is set for
  // the whole app. Only the names the Shaka bundle reads are set. Set outright, as no React Native global has them:
  // `document`, `MediaSource`, `VTTCue`, `HTMLMediaElement`, and on `navigator` `requestMediaKeySystemAccess`,
  // `mediaCapabilities` and `userAgent`. Filled only when missing, so the app's own are kept: `TextDecoder` (Hermes's
  // streams, which the Jellyfin client relies on), `crypto.subtle` and `crypto.randomUUID` (an existing `crypto` and
  // its `getRandomValues`, used for the device ID, are kept), `atob`, and the window's add/removeEventListener.
  // Debug builds only: once `document` exists, React DevTools does not try to reconnect (setUpReactDevTools.js).
  const g = globalThis as unknown as Record<string, unknown>;
  const noop = (): void => {};
  const fill = (name: string, value: unknown): void => {
    if (g[name] === undefined || g[name] === null) g[name] = value;
  };

  // A page's `document`, as far as Shaka touches it: it makes and looks up elements (see createElement above).
  g.document = {
    createElement,
    getElementsByTagName,
    addEventListener: noop,
    removeEventListener: noop,
  };
  fill("addEventListener", noop);
  fill("removeEventListener", noop);

  // Media Source Extensions and cues from the platform. `SourceBuffer` and `TextTrackCue` are not set, as in Amazon's
  // tested setup: there `TextTrackCue` is a type only in this package version, and Amazon's polyfill imports a
  // lower-case `sourcebufferimpl` the package does not export (it exports `SourceBufferImpl`), so neither is set.
  g.MediaSource = MediaSource;
  g.VTTCue = VTTCue;
  g.HTMLMediaElement = HTMLMediaElement;

  fill("TextDecoder", TextDecoder);
  const platformCrypto = WebCrypto as unknown as Record<string, unknown>;
  if (typeof g.crypto !== "object" || g.crypto === null) {
    g.crypto = {
      subtle: platformCrypto.subtle,
      randomUUID: platformCrypto.randomUUID,
    };
  } else {
    const c = g.crypto as Record<string, unknown>;
    if (c.subtle === undefined || c.subtle === null)
      c.subtle = platformCrypto.subtle;
    if (typeof c.randomUUID !== "function")
      c.randomUUID = platformCrypto.randomUUID;
  }
  fill("atob", decodeBase64);

  // Media capabilities and DRM entry points. The user agent is the Fire TV model string Amazon's Shaka patch 0014
  // ("Add AmznFireTV device support") detects; it is not the real device's, and nothing else in the app reads it.
  const nav = (
    typeof g.navigator === "object" && g.navigator !== null
      ? g.navigator
      : (g.navigator = {})
  ) as Record<string, unknown>;
  nav.requestMediaKeySystemAccess = requestMediaKeySystemAccess;
  nav.mediaCapabilities = { decodingInfo };
  nav.userAgent = "AFTCA001";
  // Last: a throw above leaves the next call to install again, not to find half the globals set.
  installed = true;
}
