import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { Guide } from "./Guide";
import { scaleFor } from "../layout/designScale";
import {
  FIT_CASES,
  flatStyle,
  marginsAt,
  TEST_WINDOW,
  withFit,
} from "../layout/testing";
import { runEngine } from "../runEngine";

// The guide keeps its menu row, the details panel and the grid to the safe area of the viewer's screen fit (S3b), and the grid is as wide as
// what is left between the two margins. Synthetic days.

jest.mock(
  "@amazon-devices/react-native-kepler",
  () => ({ useTVEventHandler: () => undefined }),
  { virtual: true },
);

const NOW = Date.UTC(2026, 10, 12, 20, 0, 0);
const RUN = runEngine({
  librarySize: 400,
  nowMs: BigInt(NOW),
  offsetMinutes: 0,
  clock: () => 0,
});

describe("the guide's margins follow the screen fit", () => {
  it("menu row, details and grid keep to the sides and (menu row, grid) to the top and bottom; the grid is the width between the margins", async () => {
    for (const [stored, share] of FIT_CASES) {
      let tree!: ReactTestRenderer;
      await act(async () => {
        tree = create(
          withFit(
            <Guide
              days={RUN.days}
              nowMs={NOW}
              describe={() => null}
              onTune={jest.fn()}
              onClose={jest.fn()}
            />,
            stored,
          ),
        );
      });
      const [side, edge] = marginsAt(share);
      const styles = tree.root
        .findAll((n) => (n.type as unknown) === "View")
        .map((n) => flatStyle(n.props.style));
      const padded = styles.filter((st) => st.paddingLeft !== undefined);
      // The menu row, the details row and the grid: all three at the side margins.
      expect(padded).toHaveLength(3);
      for (const st of padded) {
        expect([st.paddingLeft, st.paddingRight]).toEqual([side, side]);
      }
      const menu = padded.find((st) => st.gap !== undefined);
      expect(menu?.paddingTop).toBe(edge);
      const grid = padded.find((st) => st.backgroundColor !== undefined);
      expect(grid?.paddingBottom).toBe(edge);
      const s = scaleFor(TEST_WINDOW.width);
      expect(
        styles.some((st) => st.width === TEST_WINDOW.width - 2 * side - s(300)),
      ).toBe(true);
      act(() => tree.unmount());
    }
  });
});
