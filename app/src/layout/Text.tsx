import React from "react";
import { Text as NativeText, type TextProps } from "react-native";
import { guideText } from "./typography";

// Fire sets Manrope on every slot of its type scale, so text that picks no face still reads as StationBreak. React Native has
// no app-wide default font, so this is the one Text the screens use: Manrope Regular first, the caller's style over it.
const BASE = guideText("400");

export const Text = React.forwardRef<NativeText, TextProps>(
  function Text(props, ref) {
    return <NativeText ref={ref} {...props} style={[BASE, props.style]} />;
  },
);
