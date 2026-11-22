import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { Guide } from "./Guide";
import { runEngine } from "../runEngine";

// The guide with no channel at all (#123): the Fire's guide_empty words, and no "1-0 of 0 channels" range. Synthetic days.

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

function shownFor(days: React.ComponentProps<typeof Guide>["days"]): string {
  let tree: ReactTestRenderer | null = null;
  act(() => {
    tree = create(
      <Guide
        days={days}
        nowMs={NOW}
        describe={() => null}
        onTune={jest.fn()}
        onClose={jest.fn()}
      />,
    );
  });
  const json = JSON.stringify((tree as unknown as ReactTestRenderer).toJSON());
  act(() => (tree as unknown as ReactTestRenderer).unmount());
  return json;
}

describe("Guide with no channels", () => {
  it("says there is nothing on the guide yet, and shows no channel range", () => {
    const shown = shownFor([]);
    expect(shown).toContain("Nothing on the guide yet");
    expect(shown).not.toContain("Nothing is scheduled");
    expect(shown).not.toMatch(/of\W+0\W+channels/);
    expect(shown).not.toContain("1-0");
  });

  it("keeps the range for a guide that has channels", () => {
    const shown = shownFor(RUN.days);
    expect(shown).not.toContain("Nothing on the guide yet");
    expect(shown).toMatch(/of\W+\d+\W+channels/);
  });
});
