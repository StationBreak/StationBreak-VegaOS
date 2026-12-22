// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import React, { useEffect, useRef } from "react";
import { Animated, Easing, type ViewStyle } from "react-native";

// The focus fill of a programme cell, faded in and out (Fire `guideFocusMotion`, ui/GuideChrome.kt: 160 ms ease-out). Only the cell with the focus and the
// cells it has left that are still fading (several on a fast hold, as in Fire) mount this, so no other cell animates. It is an overlay, not a
// change of the card's colour, so the fade runs on the native driver.

const FOCUS_FADE_MS = 160;
/** Compose's `EaseOut`. */
const EASE_OUT = Easing.bezier(0, 0, 0.58, 1);

export function FocusFill(props: {
  focused: boolean;
  /** The opacity it mounts at: 1 shows it at once. */
  from: 0 | 1;
  /** The fade out has finished. */
  onGone: () => void;
  style: ViewStyle;
  children?: React.ReactNode;
}) {
  const { focused, onGone } = props;
  const amount = useRef(new Animated.Value(props.from)).current;
  useEffect(() => {
    const fade = Animated.timing(amount, {
      toValue: focused ? 1 : 0,
      duration: FOCUS_FADE_MS,
      easing: EASE_OUT,
      useNativeDriver: true,
    });
    fade.start(({ finished }) => {
      if (finished && !focused) {
        onGone();
      }
    });
    return () => fade.stop();
  }, [amount, focused, onGone]);
  return (
    <Animated.View
      testID="guide-cell-focus"
      style={[props.style, { opacity: amount }]}
    >
      {props.children}
    </Animated.View>
  );
}
