import React from "react";
import { BackHandler } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { Guide } from "./Guide";
import { runEngine } from "../runEngine";

// The first visit's note (Fire v1.0.0 GuideFirstVisit.kt, GuideTopPanel.kt `guidePanelOf`): in the details panel's place until the
// first key press, which dismisses it and then does its job. Synthetic days.

let mockKeys:
  ((e: { eventType: string; eventKeyAction: number }) => void) | null = null;
jest.mock(
  "@amazon-devices/react-native-kepler",
  () => ({
    useTVEventHandler: (
      h: (e: { eventType: string; eventKeyAction: number }) => void,
    ) => {
      mockKeys = h;
    },
  }),
  { virtual: true },
);

const NOW = Date.UTC(2026, 10, 12, 20, 0, 0);
const RUN = runEngine({
  librarySize: 400,
  nowMs: BigInt(NOW),
  offsetMinutes: 0,
  clock: () => 0,
});
const TITLE = "Here are your channels";
const BODY = "Choose one to watch, or press OK to keep watching this one.";

let back: () => boolean = () => false;
beforeEach(() => {
  jest.spyOn(BackHandler, "addEventListener").mockImplementation((_e, h) => {
    back = h as () => boolean;
    return { remove: jest.fn() } as unknown as ReturnType<
      typeof BackHandler.addEventListener
    >;
  });
});
afterEach(() => jest.restoreAllMocks());

function render(note: boolean | undefined): ReactTestRenderer {
  let tree: ReactTestRenderer | null = null;
  act(() => {
    tree = create(
      <Guide
        days={RUN.days}
        nowMs={NOW}
        describe={() => null}
        onTune={jest.fn()}
        onClose={jest.fn()}
        firstVisitNote={note}
      />,
    );
  });
  return tree as unknown as ReactTestRenderer;
}
const shown = (t: ReactTestRenderer) => JSON.stringify(t.toJSON());
const press = (eventType: string, eventKeyAction = 0) =>
  act(() => mockKeys?.({ eventType, eventKeyAction }));

describe("the first visit's note", () => {
  it("is shown in the panel when asked for, not otherwise", () => {
    const on = render(true);
    expect(shown(on)).toContain(TITLE);
    expect(shown(on)).toContain(BODY);
    act(() => on.unmount());
    for (const off of [false, undefined]) {
      const t = render(off);
      expect(shown(t)).not.toContain(TITLE);
      act(() => t.unmount());
    }
  });

  it("goes at the first key press, and does not come back", () => {
    const t = render(true);
    press("down");
    expect(shown(t)).not.toContain(TITLE);
    press("up");
    expect(shown(t)).not.toContain(TITLE);
    act(() => t.unmount());
  });

  it("stays for a key's release, and for a key the guide gives no meaning", () => {
    const t = render(true);
    press("down", 1);
    press("play_pause");
    expect(shown(t)).toContain(TITLE);
    act(() => t.unmount());
  });

  it("goes at Back too", () => {
    const t = render(true);
    act(() => {
      back();
    });
    expect(shown(t)).not.toContain(TITLE);
    act(() => t.unmount());
  });
});
