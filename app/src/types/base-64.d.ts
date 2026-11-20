// The functions the app uses from `base-64`: the atob fallback in src/live/player/shakaGlobals.ts, and the session
// store's blob text (secrets/blobCodec.ts). Both work on "binary strings" (one char per byte, 0-255).
declare module "base-64" {
  export function decode(input: string): string;
  export function encode(input: string): string;
}
