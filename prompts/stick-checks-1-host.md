Make the device-check spike work on a real Fire TV stick, not only the emulator. Edit ONLY these files:
spike/device-checks/App.tsx, spike/device-checks/redirect-server.js, and create spike/device-checks/host.example.ts and spike/device-checks/.gitignore.

The emulator reaches the workstation at 10.0.2.2; a stick reaches it at the workstation's LAN address, which must NEVER be committed.

1. Create spike/device-checks/.gitignore containing one line: `host.local.ts`

2. Create spike/device-checks/host.example.ts:

   // Copy to host.local.ts (git-ignored) and set the address the device uses to reach this workstation.
   // The Vega Virtual Device reaches the host at 10.0.2.2. A stick needs the workstation's LAN address.
   export const HOST = "10.0.2.2";

3. In App.tsx replace
   const BASE = "http://10.0.2.2:18731";
   with
   import { HOST } from "./host.local";
   const BASE = `http://${HOST}:18731`;
   (put the import with the other imports at the top). Change nothing else in App.tsx.

4. In redirect-server.js:
   - add near the top:
     const LISTEN = process.env.SB_LISTEN || "127.0.0.1";
     const HOST = process.env.SB_REDIRECT_HOST || "10.0.2.2";
   - replace both `.listen(A, "127.0.0.1")` and `.listen(B, "127.0.0.1")` with `.listen(A, LISTEN)` and `.listen(B, LISTEN)`;
   - in the Location header replace `http://10.0.2.2:${B}` with `http://${HOST}:${B}`;
   - add a comment line above the constants: `// SB_LISTEN=0.0.0.0 exposes the servers on the LAN for a stick; synthetic data only. SB_REDIRECT_HOST is the address the device uses.`

Keep the existing formatting style (double quotes, 2-space indent, trailing commas as in the file).
