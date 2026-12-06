import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { Library } from "@stationbreak/core";
import { LibrariesScreen } from "../libraries/LibrariesScreen";
import { SignOutQuestion } from "../live/SignOutQuestion";
import { SignInScreen } from "../signin/SignInScreen";
import { GUIDE_COLORS, type GuideTheme } from "./guideTheme";
import { withTheme } from "./testing";

// Each screen is drawn in the palette of the viewer's appearance (S2a): its page and its text take Fire's Dark or Light tokens, and none of the
// other theme's page or text colour is drawn. Synthetic data.

const LIBS = [
  { id: "a".repeat(32), name: "Films", kind: "Movies" },
] as unknown as Library[];

const screens: Record<string, () => React.ReactElement> = {
  libraries: () => (
    <LibrariesScreen
      list={() => Promise.resolve({ kind: "ok", value: LIBS })}
      save={() => Promise.resolve(true)}
      serverName="Synthetic Server"
      onFinished={() => undefined}
      onSessionLost={() => undefined}
      onBack={() => undefined}
    />
  ),
  signIn: () => (
    <SignInScreen
      onSignIn={() => Promise.resolve({ ok: true })}
      onDemo={() => undefined}
      availability={() => ({
        password: true,
        quickConnect: true,
        unavailableReason: null,
      })}
      onQuickConnect={() => ({
        cancel: () => undefined,
        finished: Promise.resolve(),
      })}
    />
  ),
  signOutQuestion: () => (
    <SignOutQuestion
      onStay={jest.fn()}
      onSignOut={() => "started"}
      keys={{ current: null }}
      now={() => 0}
    />
  ),
};

describe("the screens are drawn in the palette of the viewer's appearance", () => {
  for (const [name, make] of Object.entries(screens)) {
    it(`${name}: Dark by default, Light when chosen, and never the other theme's page or text`, async () => {
      for (const [stored, theme] of [
        [null, "dark"],
        ["light", "light"],
      ] as [string | null, GuideTheme][]) {
        let tree!: ReactTestRenderer;
        await act(async () => {
          tree = create(withTheme(make(), stored));
        });
        const drawn = JSON.stringify(tree.toJSON());
        const mine = new Set<string>([
          ...Object.values(GUIDE_COLORS[theme]),
          "transparent",
        ]);
        // Every colour the screen draws is one of this theme's tokens: a colour written into a style (a leftover white, a blue-grey) fails.
        const drawnColours = [
          ...drawn.matchAll(
            /"(?:color|backgroundColor|borderColor|placeholderTextColor)":"([^"]+)"/g,
          ),
        ].map((m) => m[1]);
        expect(drawnColours.length).toBeGreaterThan(3);
        expect(drawnColours.filter((c) => !mine.has(c))).toEqual([]);
        expect(drawn).toContain(`"color":"${GUIDE_COLORS[theme].textPrimary}"`);
        act(() => tree.unmount());
      }
    });
  }
});
