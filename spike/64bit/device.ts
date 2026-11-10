// Call this from the Vega app on the device; results go to the debug console.
import { runChecks } from "./checks.ts";
import type { FnvVectors, SplitmixVectors } from "./checks.ts";

export function runOnDevice(
  splitmixVectors: SplitmixVectors,
  fnvVectors: FnvVectors,
): void {
  const { lines, failed } = runChecks(splitmixVectors, fnvVectors, () =>
    Date.now(),
  );
  for (const line of lines) console.log(`[spike64] ${line}`);
  console.log(
    `[spike64] ${failed ? "SOME VECTORS FAILED" : "all vectors passed"}`,
  );
}
