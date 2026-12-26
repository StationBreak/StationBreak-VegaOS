import { AppRegistry } from "react-native";
import React from "react";
import { App } from "./src/App";
import { FontsGate } from "./src/layout/FontsGate";
import { RootRecovery } from "./src/RootRecovery";
import { name as appName } from "./app.json";

// Debug builds only (the probe under src/keystore): the crypto-file device checks, reported as fixed words. The literal `__DEV__`
// lets a Release bundle fold the require away, so the probe is not bundled there at all.
if (__DEV__) {
  require("./src/keystore/debugProbe").startProbe();
}

// Debug builds only (the probe under src/kids): the Kids Mode lock's PBKDF2 digests and timing, reported as fixed words and numbers.
if (__DEV__) {
  require("./src/kids/debugPbkdfProbe").startPbkdfProbe();
}

// Debug builds only: says when the JS thread did not answer for more than two seconds (src/debugStallWatch.ts).
if (__DEV__) {
  require("./src/debugStallWatch").startStallWatch();
}

// The fonts load once, before the first screen is drawn.
AppRegistry.registerComponent(appName, () => () => (
  <RootRecovery>
    <FontsGate>
      <App />
    </FontsGate>
  </RootRecovery>
));
