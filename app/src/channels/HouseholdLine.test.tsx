import React from "react";
import { Dimensions } from "react-native";
import { act, create } from "react-test-renderer";
import { flatStyle, withFit } from "../layout/testing";
import { HouseholdLine } from "./ChannelsScreen";

// "Use my collections" (Fire `HouseholdLine`): the label and the state share a row with a gap, the hint wraps under them inside the card.
// Synthetic data.

jest.mock(
  "@amazon-devices/react-native-kepler",
  () => ({ useTVEventHandler: () => undefined }),
  { virtual: true },
);
jest.mock("@shopify/flash-list", () => ({ FlashList: () => null }));

afterEach(() => {
  Dimensions.set({ window: { ...Dimensions.get("window"), width: 750 } });
});

describe.each([960, 1920])("at %i wide", (width) => {
  it("is a flex row with the label shrinking, the state apart, and a wrapping hint inside the card", async () => {
    Dimensions.set({
      window: {
        ...Dimensions.get("window"),
        width,
        height: Math.round((width * 9) / 16),
      },
    });
    const s = (px: number) => Math.round((px * width) / 1920);
    let tree!: ReturnType<typeof create>;
    await act(async () => {
      tree = create(
        withFit(
          <HouseholdLine on changesAtMs={0} focused={false} s={s} />,
          null,
        ),
      );
    });
    const byId = (id: string) =>
      tree.root.find(
        (n) => n.props.testID === id && typeof n.type === "string",
      );
    const top = flatStyle(byId("household-top").props.style);
    expect(top).toMatchObject({ flexDirection: "row", gap: s(16) });
    const label = tree.root.find(
      (n) => n.props.children === "Use my collections",
    );
    expect(flatStyle(label.props.style)).toMatchObject({ flex: 1 });
    expect(byId("household-state").props.children).toBe("On");
    const hint = byId("household-hint");
    expect(hint.props.numberOfLines).toBeUndefined();
    expect(flatStyle(hint.props.style).flexShrink).toBe(1);
    expect(hint.props.children).toMatch(/Changes start at .* tomorrow\.$/);
    // The card holds the text column (flex 1, so it ends at the card's right edge); the row grows past a fixed height.
    const card = flatStyle(byId("household-line").props.style);
    expect(card.flexDirection).toBe("row");
    expect(card.minHeight).toBeGreaterThan(0);
    expect(card.height).toBeUndefined();
    act(() => tree.unmount());
  });
});
