import React from "react";
import { Dimensions } from "react-native";
import { act, create } from "react-test-renderer";
import { flatStyle, withFit } from "../layout/testing";
import { dpFor } from "../layout/designScale";
import { CollectionsRow, COLLECTIONS_TEXT } from "./CollectionsRow";

// The first-run "Use my collections" row (Fire `CollectionsRow`): a flex row with a gap, the text column shrinking, the switch beside it.
// Synthetic data.

afterEach(() => {
  Dimensions.set({ window: { ...Dimensions.get("window"), width: 750 } });
});

describe.each([960, 1920])("at %i wide", (width) => {
  it("lays the texts (flex 1) and the switch in a gapped row, with the tomorrow line under it", async () => {
    Dimensions.set({
      window: {
        ...Dimensions.get("window"),
        width,
        height: Math.round((width * 9) / 16),
      },
    });
    let tree!: ReturnType<typeof create>;
    await act(async () => {
      tree = create(
        withFit(<CollectionsRow on tomorrow onPress={jest.fn()} />, null),
      );
    });
    const label = tree.root.find(
      (n) => n.props.children === COLLECTIONS_TEXT.label,
    );
    const texts = label.parent!;
    expect(flatStyle(texts.props.style).flex).toBe(1);
    let row = texts.parent!;
    while (flatStyle(row.props.style).flexDirection !== "row")
      row = row.parent!;
    expect(flatStyle(row.props.style)).toMatchObject({
      flexDirection: "row",
      gap: dpFor(width)(24),
    });
    const body = tree.root.find(
      (n) => n.props.children === COLLECTIONS_TEXT.body,
    );
    expect(body.props.numberOfLines).toBeUndefined();
    tree.root.find((n) => n.props.children === COLLECTIONS_TEXT.tomorrow);
    act(() => tree.unmount());
  });
});
