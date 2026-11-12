Make the second-round device checks configurable for a real stick, like the first round already is. Edit ONLY spike/device-checks/App-cache.tsx and spike/device-checks/redirect-server2.js.

1. App-cache.tsx: replace
   const H1 = "http://10.0.2.2:18731";
   with
   import { HOST } from "./host.local";
   const H1 = `http://${HOST}:18731`;
   (import goes with the other imports at the top). Change nothing else.

2. redirect-server2.js: replace
   const H1 = "10.0.2.2",
     H2 = "172.18.0.1",
   with
   const H1 = process.env.SB_REDIRECT_HOST || "10.0.2.2",
     H2 = process.env.SB_HOST2 || "172.18.0.1",
   and add, right after them:
   const LISTEN = process.env.SB_LISTEN || "127.0.0.1";
   Then change the two `.listen(A, "127.0.0.1")` / `.listen(B, "127.0.0.1")` calls to use LISTEN. Leave `.listen(A, H2)` as it is.
   Update the comment on line 2 to:
   // Hosts as seen from the device: H1 = SB_REDIRECT_HOST (default 10.0.2.2, the virtual device's host), H2 = SB_HOST2, a second address of this workstation the device can reach (default 172.18.0.1, a local bridge). SB_LISTEN=0.0.0.0 for a stick. Synthetic data only.

Keep formatting: double quotes, 2-space indent.
