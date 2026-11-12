// Globals the engine (packages/core) and the app read, that Hermes on Vega provides and the React Native type
// libraries do not declare. Only what is used is declared.
declare class TextEncoder {
  encode(input?: string): Uint8Array;
}

declare class TextDecoder {
  constructor(
    label?: string,
    options?: { fatal?: boolean; ignoreBOM?: boolean },
  );
  decode(input?: Uint8Array): string;
}

declare const performance: { now(): number };
