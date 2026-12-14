import { buildGuideModel } from "./guideModel";
import {
  DEFAULT_VIEWPORT_SPAN_MS,
  MENU_ITEMS,
  initialState,
  menuItemsOf,
  reduce,
  type GuideKey,
  type GuideNavContext,
  type GuideNavState,
} from "./guideNav";
import { dayOf, inputOf, MIN, T0, type Spec } from "./testFixtures";

// The Back ladder ends on the menu row, on Exit (the reference's ladder). Focus starts on the
// playing channel's cell on air now, so one Back reaches the menu.
const EMPTY: Spec[] = [[-120, -60, "old"]];
const TOP: Spec[] = [
  [0, 60, "a"],
  [60, 120, "b"],
  [120, 360, "c"],
];
const NEXT: Spec[] = [
  [0, 45, "d"],
  [45, 360, "e"],
];

const model = buildGuideModel(
  inputOf([dayOf(1, EMPTY), dayOf(2, TOP), dayOf(3, NEXT)]),
);
const ctx = (extra: Partial<GuideNavContext> = {}): GuideNavContext => ({
  nowMs: T0 + 10 * MIN,
  viewportSpanMs: DEFAULT_VIEWPORT_SPAN_MS,
  visibleRows: 2,
  currentChannel: 2,
  ...extra,
});

function press(state: GuideNavState, ...keys: GuideKey[]) {
  let s = state;
  let effect = null;
  for (const k of keys) {
    const r = reduce(model, s, k, ctx());
    s = r.state;
    effect = r.effect;
  }
  return { s, effect };
}
const at = (s: GuideNavState) => [s.focus?.row, s.focus?.cellIndex];

describe("menu row", () => {
  const start = initialState(model, ctx());

  it("is not focused when the guide opens", () => {
    expect(start.menu).toBeNull();
    expect(at(start)).toEqual([1, 0]);
  });

  it("is reached by Back from the playing cell, on Exit, without moving the grid focus", () => {
    const back = press(start, "back");
    expect(back.s.menu).toBe(MENU_ITEMS.length - 1);
    expect(at(back.s)).toEqual(at(start));
    expect(back.effect).toBeNull();
  });

  it("is not reached by Up: Up on the grid wraps as before", () => {
    expect(press(start, "up").s.menu).toBeNull();
  });

  it("moves between the items with Down and Up and stops at the ends", () => {
    const menu = press(start, "back", "up", "up").s;
    expect(press(menu, "down").s.menu).toBe(1);
    const exit = press(menu, "down", "down").s;
    expect(exit.menu).toBe(MENU_ITEMS.length - 1);
    expect(press(exit, "down").s.menu).toBe(MENU_ITEMS.length - 1);
    expect(press(menu, "up").s.menu).toBe(0);
    expect(press(menu, "up", "up").s.menu).toBe(0);
  });

  it("reports the focused item with Select and leaves the menu where it is", () => {
    const menu = press(start, "back", "up", "up").s;
    expect(press(menu, "select")).toEqual({
      s: menu,
      effect: { type: "menu", item: "channels" },
    });
    expect(press(menu, "down", "select").effect).toEqual({
      type: "menu",
      item: "settings",
    });
    expect(press(menu, "down", "down", "select").effect).toEqual({
      type: "menu",
      item: "exit",
    });
  });

  it("closes the guide on Back, and Left and Right do nothing", () => {
    const menu = press(start, "back", "up", "up").s;
    expect(press(menu, "back").effect).toEqual({ type: "close" });
    expect(press(menu, "left")).toEqual({ s: menu, effect: null });
    expect(press(menu, "right")).toEqual({ s: menu, effect: null });
  });

  it("does not leave the sheet on Up or Down at its ends", () => {
    const first = press(start, "back", "up", "up").s;
    expect(press(first, "up").s.menu).toBe(0);
    const last = press(start, "back").s;
    expect(press(last, "down").s.menu).toBe(MENU_ITEMS.length - 1);
  });
});

describe("the Menu key (the reference opens the menu sheet from the guide with it, and closes it with it)", () => {
  const start = initialState(model, ctx());

  it("opens the menu row on Channels from the grid, without moving the grid focus", () => {
    const r = press(start, "menu");
    expect(r.s.menu).toBe(0);
    expect(at(r.s)).toEqual(at(start));
    expect(r.effect).toBeNull();
  });

  it("closes the info it was pressed over, and leaves the channel column", () => {
    const over = { ...start, infoOpen: true, onChannel: true };
    const r = press(over, "menu");
    expect(r.s.menu).toBe(0);
    expect(r.s.infoOpen).toBe(false);
  });

  it("closes the menu row again, back on the grid at the same focus", () => {
    const r = press(start, "menu", "menu");
    expect(r.s.menu).toBeNull();
    expect(at(r.s)).toEqual(at(start));
  });

  it("reaches Settings in two more presses: Menu, Down, then Select reports it", () => {
    const r = press(start, "menu", "down", "select");
    expect(r.effect).toEqual({ type: "menu", item: "settings" });
  });

  it("works from an empty guide too", () => {
    const empty = buildGuideModel(inputOf([dayOf(1, EMPTY)]));
    const s0 = initialState(empty, ctx());
    expect(reduce(empty, s0, "menu", ctx()).state.menu).toBe(0);
  });
});

describe("Back on the menu row (the reference: a menu the Menu key opened is closed by Back; one the Back ladder opened is left by Back)", () => {
  const start = initialState(model, ctx());

  it("a menu row the Menu key opened is closed by Back, back on the grid at the same focus", () => {
    const r = press(start, "menu", "back");
    expect(r.s.menu).toBeNull();
    expect(at(r.s)).toEqual(at(start));
    expect(r.effect).toBeNull();
  });

  it("still closes after moving along the row", () => {
    const r = press(start, "menu", "down", "down", "back");
    expect(r.s.menu).toBeNull();
    expect(r.effect).toBeNull();
  });

  it("a second Back after that climbs the ladder to the menu row and a third leaves, as from the grid", () => {
    const r = press(start, "menu", "back", "back");
    expect(r.s.menu).toBe(MENU_ITEMS.length - 1);
    expect(r.effect).toBeNull();
    expect(press(r.s, "back").effect).toEqual({ type: "close" });
  });

  it("the menu row the Back ladder opened is still left by one more Back", () => {
    const r = press(start, "back", "back");
    expect(r.effect).toEqual({ type: "close" });
  });

  it("a menu row opened by Back, then closed by Menu and opened again by Menu, is closed by Back (the opener is the last one)", () => {
    const r = press(start, "back", "menu", "menu", "back");
    expect(r.s.menu).toBeNull();
    expect(r.effect).toBeNull();
  });

  it("a menu row opened by Menu, closed by Menu and reopened by the Back ladder, is left by Back", () => {
    const r = press(start, "menu", "menu", "back", "back");
    expect(r.effect).toEqual({ type: "close" });
  });
});

describe("the reference's parity rules for the menu row (Back from any row, Select on Exit)", () => {
  const start = initialState(model, ctx());
  const exitEffect = { type: "menu", item: "exit" };

  it("a row the Back ladder opened is left by Back from ANY item, Exit or not", () => {
    for (const ups of [0, 1, 2]) {
      const keys: GuideKey[] = [
        "back",
        ...Array<GuideKey>(ups).fill("up"),
        "back",
      ];
      expect(press(start, ...keys).effect).toEqual({ type: "close" });
    }
  });

  it("a row the Menu key opened is closed by Back from ANY item, Exit or not", () => {
    for (const downs of [0, 1, 2]) {
      const keys: GuideKey[] = [
        "menu",
        ...Array<GuideKey>(downs).fill("down"),
        "back",
      ];
      const r = press(start, ...keys);
      expect(r.s.menu).toBeNull();
      expect(r.effect).toBeNull();
    }
  });

  it("Select on Exit leaves whichever way the row was opened", () => {
    expect(press(start, "menu", "down", "down", "select").effect).toEqual(
      exitEffect,
    );
    expect(press(start, "back", "select").effect).toEqual(exitEffect);
  });

  it("Select on Exit leaves even after a Back closed a Menu-opened row and the Back ladder reopened it", () => {
    expect(press(start, "menu", "back", "back", "select").effect).toEqual(
      exitEffect,
    );
  });
});

describe("the menu's items (GUIDE_SETTINGS_MENU: the Fire's Channels / Settings / Exit; Sign out lives in the Settings sheet)", () => {
  it("are Channels, Settings and Exit by default, and the earlier Channels, Sign out and Exit with the switch off", () => {
    expect(MENU_ITEMS).toEqual(["channels", "settings", "exit"]);
    expect(menuItemsOf(true)).toEqual(["channels", "settings", "exit"]);
    expect(menuItemsOf(false)).toEqual(["channels", "signOut", "exit"]);
  });

  it("the context's own list is what Select reports and where the row ends (the switch off reports Sign out)", () => {
    const off = ctx({ menuItems: menuItemsOf(false) });
    const menu = reduce(
      model,
      reduce(model, initialState(model, off), "menu", off).state,
      "down",
      off,
    ).state;
    expect(reduce(model, menu, "select", off).effect).toEqual({
      type: "menu",
      item: "signOut",
    });
  });
});
