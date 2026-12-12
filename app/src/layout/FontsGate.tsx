import React from "react";
import { useFonts } from "@amazon-devices/expo-font";
import { FONT_FILES } from "./typography";

/**
 * Loads the bundled fonts once and draws nothing until they are ready (the documented useFonts pattern). If loading fails the
 * children are drawn anyway, with the platform font, rather than leave a black screen.
 */
export function FontsGate(props: { children: React.ReactNode }) {
  const [loaded, error] = useFonts(FONT_FILES);
  return loaded || error !== null ? <>{props.children}</> : null;
}
