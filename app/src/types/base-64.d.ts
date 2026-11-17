// The one function the app uses from `base-64` (the atob fallback in src/live/player/shakaGlobals.ts).
declare module "base-64" {
  export function decode(input: string): string;
}
