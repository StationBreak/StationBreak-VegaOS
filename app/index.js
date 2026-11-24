import { AppRegistry } from "react-native";
import { App } from "./src/App";
import { name as appName } from "./app.json";

// Debug builds only (the probe under src/keystore): the crypto-file device checks, reported as fixed words. The literal `__DEV__`
// lets a Release bundle fold the require away, so the probe is not bundled there at all.
if (__DEV__) {
  require("./src/keystore/debugProbe").startProbe();
}

AppRegistry.registerComponent(appName, () => App);
