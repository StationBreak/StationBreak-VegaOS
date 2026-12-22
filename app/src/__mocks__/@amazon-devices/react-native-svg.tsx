// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";

// Jest's stand-in for `@amazon-devices/react-native-svg`: the package ships empty stubs (the real library is deployed on the device with the
// system), so each element is a host element of its own name, keeping its props and children for a test to read.

const element = (name: string) => {
  const Mock = (props: Record<string, unknown>) =>
    React.createElement(name, props);
  Mock.displayName = name;
  return Mock;
};

export const Svg = element("Svg");
export const Path = element("Path");
export const Circle = element("Circle");
export const Ellipse = element("Ellipse");
export const Rect = element("Rect");
export const Text = element("SvgText");
export const Defs = element("Defs");
export const LinearGradient = element("LinearGradient");
export const RadialGradient = element("RadialGradient");
export const Stop = element("Stop");
export const G = element("G");
export const ClipPath = element("ClipPath");
