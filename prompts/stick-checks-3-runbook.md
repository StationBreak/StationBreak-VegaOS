Edit ONLY docs/spikes/vega-device-checks.md, and only its `## How to rerun` section (from that heading up to, not including, `## Second round`). Replace the section with this content, keeping the wording plain and the line width near 120:

## How to rerun

The apps read the server address from `spike/device-checks/host.local.ts`, which is git-ignored. Copy
`host.example.ts` to `host.local.ts` and set `HOST`: `10.0.2.2` on the virtual device, the workstation's LAN address on
a stick. Never commit that file or the address.

Virtual device:

1. `source ~/vega/env`, then `vega virtual-device start`.
2. `vega project generate -t helloWorld -n StationBreak --packageId tv.stationbreak.app -o <empty dir>`, then copy
   `spike/device-checks/App.tsx` over `src/App.tsx` and `host.local.ts` into `src/`.
3. `node spike/device-checks/redirect-server.js` (loopback only by default), then in the app directory run
   `npm install && npm run build:debug && vega run-app build/x86_64-debug/stationbreak_x86_64.vpkg`.
4. The app posts its results back to the server, which prints them under `REPORT`.

Stick (Developer Mode enabled, on the same network as the workstation):

1. Set `HOST` in `host.local.ts` to the workstation's LAN address.
2. Start the server with `SB_LISTEN=0.0.0.0 SB_REDIRECT_HOST=<that address> node spike/device-checks/redirect-server.js`.
   This exposes it on the LAN; it serves synthetic data only. Stop it when done.
3. Build as above and install the package built for the stick's architecture (see the `build/` directory) with
   `vega run-app`, with the stick selected as the target device.
4. For the second round use `App-cache.tsx` and `redirect-server2.js` the same way; also set `SB_HOST2` to a second
   address of the workstation the stick can reach (for example its `.local` name), for the host-change cases.

Do not change any other part of the file.
