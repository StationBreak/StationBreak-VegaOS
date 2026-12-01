import React from "react";
import * as ReactNative from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { DAY_START, MIN, dayOf } from "../live/liveFixtures";
import { Guide } from "./Guide";

// What the hint line says OK does on a later programme, and that OK does it (the Fire's "OK Watch channel", GuideScreen.kt:405-420).

type KeyEvent = { eventType: string; eventKeyAction: number };
let mockKeys: ((e: KeyEvent) => void) | null = null;
jest.mock(
  "@amazon-devices/react-native-kepler",
  () => ({
    useTVEventHandler: (h: (e: KeyEvent) => void) => {
      mockKeys = h;
    },
  }),
  { virtual: true },
);
jest.mock("../debugTrace", () => ({
  trace: jest.fn(),
  errorClass: () => "error",
}));

const base = dayOf(1, [
  [0, 60, "a", 0],
  [60, 120, "b", 0],
]);
const DAYS = [
  { ...base, channel: { ...base.channel, source: { kind: "custom" } } },
] as unknown as React.ComponentProps<typeof Guide>["days"];

const key = (eventType: string) =>
  act(() => mockKeys?.({ eventType, eventKeyAction: 0 }));

function mount(): { tree: ReactTestRenderer; onTune: jest.Mock } {
  const onTune = jest.fn();
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <Guide
        days={DAYS}
        nowMs={DAY_START + 10 * MIN}
        describe={(id) => ({
          title: `Show ${id}`,
          seriesName: null,
          kind: "Movie",
          seasonNumber: null,
          episodeNumber: null,
          productionYear: null,
          runtimeMs: null,
        })}
        onTune={onTune}
        onClose={jest.fn()}
        dayEndMs={DAY_START + 1440 * MIN}
      />,
    );
  });
  return { tree, onTune };
}
const lines = (tree: ReactTestRenderer): string[] =>
  tree.root
    .findAll((n) => (n.type as unknown) === "Text")
    .map((n) => n.children.join(""));

beforeEach(() => {
  jest.spyOn(ReactNative, "useWindowDimensions").mockReturnValue({
    width: 1920,
    height: 1080,
    scale: 1,
    fontScale: 1,
  });
});
afterEach(() => jest.restoreAllMocks());

describe("OK on a later programme", () => {
  it("says Watch channel, and tunes that channel", () => {
    const { tree, onTune } = mount();
    key("right");
    expect(lines(tree).join("|")).toContain("OK  Watch channel");
    expect(lines(tree).join("|")).not.toContain("OK  Info");
    key("select");
    expect(onTune).toHaveBeenCalledTimes(1);
  });

  it("on the programme on air says Watch", () => {
    const { tree } = mount();
    expect(lines(tree).join("|")).toContain("OK  Watch  ·");
  });
});
