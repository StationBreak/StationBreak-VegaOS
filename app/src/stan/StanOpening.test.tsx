// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { readFileSync } from "fs";
import { join } from "path";
import React from "react";
import * as ReactNative from "react-native";
import { StyleSheet } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { FACE_ASCENT, StanOpening } from "./StanOpening";

// Where the name and the tagline stand: each line's baseline on Fire's (880 and 952 of a 1080 stage), by the line the engine measured.

/** A bundled face's ascent in ems, from its `hhea` and `head` tables. */
const ascentOf = (file: string): number => {
  const d = readFileSync(join(__dirname, "../../assets/fonts", file));
  const table = (tag: string) => {
    for (let i = 0; i < d.readUInt16BE(4); i++) {
      const at = 12 + 16 * i;
      if (d.toString("latin1", at, at + 4) === tag) {
        return d.readUInt32BE(at + 8);
      }
    }
    throw new Error(tag);
  };
  return d.readInt16BE(table("hhea") + 4) / d.readUInt16BE(table("head") + 18);
};

const trees: ReactTestRenderer[] = [];
beforeEach(() => {
  jest.useFakeTimers();
  jest
    .spyOn(ReactNative, "useWindowDimensions")
    .mockReturnValue({ width: 1920, height: 1080, scale: 1, fontScale: 1 });
  jest
    .spyOn(ReactNative.Dimensions, "get")
    .mockReturnValue({ width: 1920, height: 1080, scale: 1, fontScale: 1 });
});
afterEach(() => {
  act(() => trees.splice(0).forEach((t) => t.unmount()));
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const mount = () => {
  act(() => {
    trees.push(
      create(
        <StanOpening
          appReady={false}
          skip={false}
          onHandOver={jest.fn()}
          onDissolved={jest.fn()}
        />,
      ),
    );
  });
  return trees[trees.length - 1];
};

const line = (tree: ReactTestRenderer, words: string) =>
  tree.root.findAll(
    (n) => (n.type as unknown) === "Text" && n.props.children === words,
  )[0];

/** The `top` of the box the line `words` stands in. */
const topOf = (tree: ReactTestRenderer, words: string): number => {
  let node = line(tree, words).parent;
  while (node !== null) {
    const top = StyleSheet.flatten(node.props.style)?.top;
    if (typeof top === "number") return top;
    node = node.parent;
  }
  throw new Error(words);
};

const measure = (
  tree: ReactTestRenderer,
  words: string,
  measured: { y: number; ascender: number },
) =>
  act(() => {
    line(tree, words).props.onTextLayout({
      nativeEvent: { lines: [measured] },
    });
  });

const LINES = [
  ["Station ", 880, 150, "title", "Ranchers-Regular.ttf", 140],
  ["PUT YOUR FEET UP", 952, 28, "tagline", "SpaceMono-Bold.ttf", 29],
] as const;

describe("the opening's lettering", () => {
  it("is not font-scaled, as Fire's stage sizes are not", () => {
    const tree = mount();
    for (const words of ["Station ", "Break", "PUT YOUR FEET UP"]) {
      expect(line(tree, words).props.allowFontScaling).toBe(false);
    }
  });

  it.each(LINES)(
    "puts %j's measured baseline on Fire's %i",
    (words, baseline, _size, _face, _file, ascender) => {
      const tree = mount();
      measure(tree, words, { y: 3, ascender });
      expect(topOf(tree, words)).toBe(baseline - 3 - ascender);
    },
  );

  it.each(LINES)(
    "keeps %j's estimate when the ascender is far from it",
    (words, baseline, size, face) => {
      const estimate = size * FACE_ASCENT[face];
      const tree = mount();
      // Physical px on a 2x screen, and the reverse.
      for (const ascender of [estimate * 2, estimate / 2]) {
        measure(tree, words, { y: 0, ascender });
        expect(topOf(tree, words)).toBeCloseTo(baseline - estimate);
      }
    },
  );

  it.each(LINES)(
    "places %j by its face's own ascent until the engine says",
    (words, baseline, size, face, file) => {
      expect(FACE_ASCENT[face]).toBeCloseTo(ascentOf(file), 3);
      const tree = mount();
      expect(topOf(tree, words)).toBeCloseTo(baseline - size * ascentOf(file));
      // A line box of the face's own height: a set one would move the baseline by an amount the event does not say.
      expect(
        StyleSheet.flatten(line(tree, words).props.style).lineHeight,
      ).toBeUndefined();
      // An event with no usable line keeps that place.
      measure(tree, words, { y: 0, ascender: 0 });
      expect(topOf(tree, words)).toBeCloseTo(baseline - size * ascentOf(file));
    },
  );
});

it("draws the name and Stan from one loop, as Fire's one frame clock", () => {
  const timing = jest.spyOn(ReactNative.Animated, "timing");
  mount();
  expect(
    timing.mock.calls.filter(([, config]) => config.duration === 6400),
  ).toHaveLength(1);
});
