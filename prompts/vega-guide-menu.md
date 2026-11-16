Add the reference's menu row above the guide grid to the Vega guide's navigation reducer (issue #89 part 3b-2; the
Roku port has the same row: Channels, Sign out, Exit). Edit ONLY app/src/guide/guideNav.ts and add ONE new test file
app/src/guide/guideNav.menu.test.ts. Do not change behaviour of any existing test (read app/src/guide/guideNav.test.ts
and keep every case passing). Keep the code style (TypeScript strict, no any, 2 spaces, double quotes, trailing commas,
plain-English comments). Never log.

1. Export `type MenuItem = "channels" | "signOut" | "exit"` and `const MENU_ITEMS: readonly MenuItem[] = ["channels",
   "signOut", "exit"]`.
2. GuideNavState gets `readonly menu: number | null` — the focused menu item's index while focus is on the menu row,
   else null. initialState sets it to null.
3. GuideEffect gets `| { readonly type: "menu"; readonly item: MenuItem }`.
4. reduce, when state.menu is null: Up from the first row that has cells (the topmost row Up would otherwise wrap from
   — read the existing up handling; Up on the topmost reachable row currently wraps to the bottom) now moves focus to
   the menu row instead: menu 0, everything else unchanged. Up wrapping from other rows is unchanged. Also, where the
   Back ladder currently ends by closing the guide, keep it closing (no change).
5. reduce, when state.menu is not null:
   - left / right: move within MENU_ITEMS, stopping at the ends (no wrap).
   - down: menu null (back to the grid at the focus it had).
   - up: nothing changes.
   - select: effect { type: "menu", item: MENU_ITEMS[menu] }, state unchanged.
   - back: menu null (returns to the grid; it does not close the guide).
6. Update the file's top comment: the menu row is now ported (Channels / Sign out / Exit, as the Roku port; the
   reference's Settings is not here yet).
7. Tests: Up from the top row reaches the menu with menu 0; right twice reaches exit, a third right stays; left stops
   at channels; select on each item gives the matching effect; down and back return to the grid with the same focus;
   up on the menu does nothing; initialState has menu null. Build states and contexts the way guideNav.test.ts does
   (copy the minimal helpers you need into the new file).
Run nothing.

NOTE (after review): what shipped differs from this prompt. The menu row is reached by the Back ladder, not by Up: the
ladder ends on the menu row focused on Exit, Back there closes the guide (leaves live TV), and Up on the grid wraps as
before. See app/src/guide/guideNav.ts and guideNav.menu.test.ts for the behaviour.
