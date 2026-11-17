import {
  HTMLMediaElement,
  MediaError,
  MediaSource,
  TextDecoder,
  TextTrackImpl,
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

/** Sets what `document.createElement` answers. Called with the player before a Shaka player is made, and null after. */
export function setShakaMediaElement(player: unknown): void {
  mediaElement = player;
  // Amazon's integration also reads the player from `global.gmedia`.
  (globalThis as unknown as { gmedia: unknown }).gmedia = player;
}

let installed = false;

/** Installs the globals once; later calls do nothing. */
export function installShakaGlobals(): void {
  if (installed) return;
  installed = true;
  const g = globalThis as unknown as Record<string, unknown>;
  if (typeof g.window !== "object" || g.window === null) g.window = g;
  const w = g.window as Record<string, unknown>;
  const both = (name: string, value: unknown): void => {
    g[name] = value;
    w[name] = value;
  };
  const noop = (): void => {};

  // A page's `document` and `Element`, as far as Shaka touches them: it makes and looks up a video element.
  g.document = {
    createElement: (): unknown => mediaElement,
    getElementsByTagName: (): unknown => mediaElement,
    addEventListener: noop,
    removeEventListener: noop,
  };
  g.Element = class Element {
    constructor(readonly tagName: string) {}
  };
  g.Node = { TEXT_NODE: 3, CDATA_SECTION_NODE: 4 };

  // Media Source Extensions, text tracks and media errors from the platform.
  // `SourceBuffer` and `TextTrackCue` are left unset, as in Amazon's tested setup: on this platform package version
  // `TextTrackCue` is a type only and Amazon's polyfill imports a `sourcebufferimpl` the package does not export, so
  // the integration Amazon ships runs without either (Shaka uses `VTTCue` for cues).
  both("MediaSource", MediaSource);
  both("VTTCue", VTTCue);
  both("TextTrack", TextTrackImpl);
  both("MediaError", MediaError);
  g.HTMLMediaElement = HTMLMediaElement;
  const proto = (
    HTMLMediaElement as unknown as { prototype: Record<string, unknown> }
  ).prototype;
  if (typeof proto.getElementsByTagName !== "function") {
    proto.getElementsByTagName = (): unknown[] => [];
  }

  // Text decoding, crypto (AES-128 HLS) and base64, which Hermes may lack.
  w.TextDecoder = TextDecoder;
  w.crypto = WebCrypto;
  if (typeof g.atob !== "function") both("atob", decodeBase64);
  w.fetch = g.fetch;
  w.addEventListener = noop;
  w.removeEventListener = noop;

  // Media capabilities and DRM entry points, and the device string Shaka's platform checks expect on Fire TV.
  const nav = (
    typeof g.navigator === "object" && g.navigator !== null
      ? g.navigator
      : (g.navigator = {})
  ) as Record<string, unknown>;
  nav.requestMediaKeySystemAccess = requestMediaKeySystemAccess;
  nav.mediaCapabilities = { decodingInfo };
  nav.userAgent = "AFTCA001";
}
