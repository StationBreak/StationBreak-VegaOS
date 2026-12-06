import React from "react";
import { Image, Text } from "react-native";
import { act, create } from "react-test-renderer";
import { MARK_ASSETS } from "./markAssets";
import * as markSource from "./markSource";
import { ChannelMark } from "./ChannelMark";

const BOX = { width: 100, height: 56 };
const mount = (
  markKey: string | null,
  initials: string,
  tint: string | null = null,
) => {
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(
      <ChannelMark
        markKey={markKey}
        initials={initials}
        box={BOX}
        fontSize={24}
        color="#fff"
        tint={tint}
      />,
    );
  });
  return tree;
};

describe("ChannelMark", () => {
  it("draws the image for a bundled key, with no initials", () => {
    const tree = mount("little-farm", "Lf");
    const images = tree.root.findAllByType(Image);
    expect(images).toHaveLength(1);
    expect(images[0].props.source).toBe(MARK_ASSETS["little-farm"].colour[64]);
    expect(tree.root.findAllByType(Text)).toHaveLength(0);
  });

  it("with no tint (Dark) draws the colour render as it is; with a tint (Light) the mono render, in the tint (Fire's markTint)", () => {
    const plain = mount("little-farm", "Lf").root.findByType(Image);
    expect(plain.props.source).toBe(MARK_ASSETS["little-farm"].colour[64]);
    expect(plain.props.tintColor).toBeUndefined();
    const tinted = mount("little-farm", "Lf", "#1C1B19").root.findByType(Image);
    expect(tinted.props.source).toBe(MARK_ASSETS["little-farm"].mono[64]);
    expect(tinted.props.tintColor).toBe("#1C1B19");
  });

  it("draws the initials for a custom channel or a key with no file", () => {
    for (const key of [null, "no-such-key"]) {
      const tree = mount(key, "Lf");
      expect(tree.root.findAllByType(Image)).toHaveLength(0);
      expect(tree.root.findByType(Text).props.children).toBe("Lf");
    }
  });

  it("keeps non-Latin initials as given", () => {
    for (const initials of ["ПМ", "東夜"]) {
      expect(mount(null, initials).root.findByType(Text).props.children).toBe(
        initials,
      );
    }
  });

  it("a key with no mono render draws its colour render as it is on Light: NOT tinted (a tint would make it a silhouette)", () => {
    const colour = MARK_ASSETS["little-farm"].colour[64];
    const spy = jest
      .spyOn(markSource, "markSourceOf")
      .mockImplementation((_key, variant) =>
        variant === "colour" ? colour : null,
      );
    const image = mount("little-farm", "Lf", "#1C1B19").root.findByType(Image);
    expect(image.props.source).toBe(colour);
    expect(image.props.tintColor).toBeUndefined();
    spy.mockRestore();
  });

  it("a key with neither render draws its initials on Light too", () => {
    const tree = mount("no-such-key", "Lf", "#1C1B19");
    expect(tree.root.findAllByType(Image)).toHaveLength(0);
    expect(tree.root.findByType(Text).props.children).toBe("Lf");
  });
});
