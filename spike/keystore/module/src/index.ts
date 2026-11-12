import native from "./turbo-modules/KeystoreSpike";

export type EnsureKeyResult = {
  created: boolean;
  level: string;
  exportable: string;
};
export type SealResult = { ivB64: string; ctB64: string };
type Err = { error: string };

const parse = <T>(s: string): T => JSON.parse(s) as T;

export const KeystoreSpike = {
  ensureKey: (name: string) =>
    parse<EnsureKeyResult | Err>(native.ensureKey(name)),
  seal: (name: string, plaintextB64: string, aadB64: string) =>
    parse<SealResult | Err>(native.seal(name, plaintextB64, aadB64)),
  open: (name: string, ivB64: string, ctB64: string, aadB64: string) =>
    parse<{ plaintextB64: string } | Err>(
      native.open(name, ivB64, ctB64, aadB64),
    ),
  removeKey: (name: string) =>
    parse<{ removed: boolean } | Err>(native.removeKey(name)),
};
