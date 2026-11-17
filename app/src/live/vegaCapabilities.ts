import { decodingInfo } from "@amazon-devices/react-native-w3cmedia";
import type { DeviceCapabilities } from "@stationbreak/core";
import { trace } from "../debugTrace";
import { probeCapabilities } from "./capabilityProbe";

// What the app tells the server this device can play: the platform's own answer (capabilityProbe.ts, #142), asked once
// per app run, on the first stream described. The probe never throws; on any failure it answers the conservative table.

let probed: Promise<DeviceCapabilities> | null = null;

/** This device's capabilities, probed once with the platform's `decodingInfo`. */
export function vegaCapabilities(): Promise<DeviceCapabilities> {
  if (probed === null) {
    probed = probeCapabilities((query) => decodingInfo(query)).then(
      ({ capabilities, outcome }) => {
        // Debug builds only: how the probe ended and how many video codecs it found.
        trace("caps:probe", outcome, capabilities.videoCodecs.length);
        return capabilities;
      },
    );
  }
  return probed;
}
