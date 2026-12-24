import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  LinearGradient,
  Rect,
  Stop,
  Svg,
} from "@amazon-devices/react-native-svg";
import { Guide } from "./Guide";
import { useCoverPictureLabel } from "./labelCover";
import type { PictureLead } from "./pictureLabel";
import { GUIDE_COLORS } from "../layout/guideTheme";
import { flatStyle, TEST_WINDOW } from "../layout/testing";
import { runEngine } from "../runEngine";

// The picture label's scrim (Fire PictureLabelBar.kt) and the menu rows' weight (Fire GuideMenu.kt). Synthetic days.

let mockKey: (e: unknown) => void = () => undefined;
jest.mock(
  "@amazon-devices/react-native-kepler",
  () => ({
    useTVEventHandler: (handler: (e: unknown) => void) => {
      mockKey = handler;
    },
  }),
  { virtual: true },
);

const NOW = Date.UTC(2026, 10, 12, 20, 0, 0);
// The first row of this run's guide.
const ON_AIR = 57;
const RUN = runEngine({
  librarySize: 400,
  nowMs: BigInt(NOW),
  offsetMinutes: 0,
  clock: () => 0,
});

function mount(pictureLead?: PictureLead): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <Guide
        days={RUN.days}
        nowMs={NOW}
        describe={() => null}
        onTune={jest.fn()}
        onClose={jest.fn()}
        currentChannel={ON_AIR}
        pictureLead={pictureLead}
      />,
    );
  });
  return tree;
}

it("fades the label's scrim as Fire's: page at 88% down 24 of its 32 dp, then to nothing", () => {
  const tree = mount();
  const gradient = tree.root.findByType(LinearGradient);
  expect(gradient.props).toMatchObject({ x1: 0, y1: 0, x2: 0, y2: 1 });
  const page = GUIDE_COLORS.dark.page;
  expect(
    gradient
      .findAllByType(Stop)
      .map((s) => [s.props.offset, s.props.stopColor, s.props.stopOpacity]),
  ).toEqual([
    [0, page, 0.88],
    [0.75, page, 0.88],
    [1, page, 0],
  ]);
  // 32 dp is 64 px of the 1920-wide design.
  const height = (64 * TEST_WINDOW.width) / 1920;
  const [svg] = tree.root
    .findAllByType(Svg)
    .filter((n) => n.findAllByType(LinearGradient).length > 0);
  expect(svg!.props.height).toBeCloseTo(height, 0);
  expect(svg!.findByType(Rect).props).toMatchObject({
    height: svg!.props.height,
    width: svg!.props.width,
    fill: `url(#${gradient.props.id})`,
  });
});

it("draws the menu rows at Fire's Medium weight", () => {
  const tree = mount();
  act(() => mockKey({ eventType: "menu", eventKeyAction: 0 }));
  const labels = tree.root
    .findAll((n) => (n.type as unknown) === "Text")
    .filter((n) =>
      ["Channels", "Settings", "Exit"].includes(
        [n.props.children].flat().join(""),
      ),
    );
  expect(labels).toHaveLength(3);
  for (const label of labels) {
    expect(flatStyle(label.props.style).fontFamily).toBe("Manrope-Medium");
  }
});

it("leaves the label off while a page over the guide covers it", () => {
  const tree = mount();
  const scrims = () => tree.root.findAllByType(LinearGradient).length;
  function Page(): null {
    useCoverPictureLabel(true);
    return null;
  }
  let page!: ReactTestRenderer;
  act(() => {
    page = create(<Page />);
  });
  expect(scrims()).toBe(0);
  act(() => page.unmount());
  expect(scrims()).toBe(1);
});

it("draws the live screen's lead with Fire's colon", () => {
  const words = (node: unknown): string =>
    typeof node === "string"
      ? node
      : Array.isArray(node)
        ? node.map(words).join("")
        : words((node as { children?: unknown } | null)?.children ?? []);
  const later = mount({ label: "upNext", title: "A later show" });
  expect(words(later.toJSON())).toContain("Up next: ");
  expect(words(later.toJSON())).toContain("A later show");
  const spoken = later.root.findAll(
    (n) => n.props.accessibilityLabel === "57 Up next: A later show",
  );
  expect(spoken.length).toBeGreaterThan(0);
});
