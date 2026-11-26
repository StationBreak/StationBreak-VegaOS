import { Dimensions } from "react-native";
import { decodingInfo } from "@amazon-devices/react-native-w3cmedia";
import type { DeviceCapabilities } from "@stationbreak/core";
import { trace } from "../debugTrace";
import { probeCapabilities } from "./capabilityProbe";

// What the app tells the server this device can play: the platform's own answer (capabilityProbe.ts, #142), asked once
// per app run, on the first stream described. The probe never throws; on any failure it answers the conservative table.

let probed: Promise<DeviceCapabilities> | null = null;

/** The screen's width and height in whole pixels, as the platform reports them; a value that is not a number is left out. */
function traceDisplay(): void {
  try {
    const { width, height } = Dimensions.get("screen");
    if (Number.isFinite(width))
      trace("caps:display", "width", Math.round(width));
    if (Number.isFinite(height))
      trace("caps:display", "height", Math.round(height));
  } catch {
    // No screen size to report.
  }
}

/** This device's capabilities, probed once with the platform's `decodingInfo`. */
export function vegaCapabilities(): Promise<DeviceCapabilities> {
  if (probed === null) {
    probed = probeCapabilities((query) => decodingInfo(query)).then(
      ({ capabilities, outcome, rungs }) => {
        // Debug builds only: how the probe ended and how many video codecs it found.
        trace("caps:probe", outcome, capabilities.videoCodecs.length);
        // Debug builds only: the screen size the app can see, and the ladder rung each codec was kept at (0 is the top).
        traceDisplay();
        for (const { codec, index } of rungs) trace("caps:rung", codec, index);
        return capabilities;
      },
    );
  }
  return probed;
}
