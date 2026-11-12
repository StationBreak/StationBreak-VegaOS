import type { KeplerTurboModule } from "@amazon-devices/keplerscript-turbomodule-api";
import { TurboModuleRegistry } from "@amazon-devices/keplerscript-turbomodule-api";

// Each native method returns a JSON string (parsed by the wrapper in index.ts).
export interface KeystoreSpikeNative extends KeplerTurboModule {
  ensureKey: (name: string) => string;
  seal: (name: string, plaintextB64: string, aadB64: string) => string;
  open: (name: string, ivB64: string, ctB64: string, aadB64: string) => string;
  removeKey: (name: string) => string;
}

export default TurboModuleRegistry.getEnforcing<KeystoreSpikeNative>(
  "KeystoreSpike",
);
