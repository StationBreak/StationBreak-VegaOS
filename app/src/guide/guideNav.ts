import { backHint, okHint, type KeyHintPair } from "../layout/keyHints";
import { SLOT_MS, type GuideCell, type GuideModel } from "./guideModel";

// The guide's navigation as a pure reducer. Behaviour ported from the reference's feature/guide:
//   GuideFocus.kt   `move` (Left/Right step cell by cell and stop at the ends; Up/Down skip rows with no cells, wrap,
//                   and go by the time anchor, never earlier than now), `viewportStartFor` (the visible time range
//                   moves in whole half hours, only as far as needed to show the focused cell),
//                   `firstVisibleRowFor` (rows scroll one at a time), `initialFocus` (the cell on air now on the
//                   playing channel, else the first row with cells).
//   GuideViewModel.kt `back()` (the Back ladder), `select` (`selectOutcome`: a programme tunes its channel at any time, any
//                   other cell only while on air; the earlier Vega rule, behind `GUIDE_SELECT_LIKE_FIRE`, opened a later
//                   programme's info instead) and the channel column (#631: Left from a row's
//                   earliest cell reaches it, Right or Back returns, OK opens the channel's About sheet).
// The menu sheet on the left edge is the reference's: Channels / Settings / Exit (`GuideMenuEntry`, the Fire has no Sign out entry: it is the
// Settings sheet's Account row), behind `GUIDE_SETTINGS_MENU`; with it off the earlier row Channels / Sign out / Exit. As in the reference, the Back ladder ends there, on Exit; Back from the menu row leaves the guide
// (the caller leaves live TV), Up and Down move between the items and stop at the ends, Left and Right do nothing, and Select reports the
// chosen item as an effect. Up and Down on the grid wrap as before. Focus here is by (row, cell index), which is valid for one model; build the model once per window and
// rebuild the state if the window changes.

export type GuideKey =
  "up" | "down" | "left" | "right" | "select" | "back" | "menu";

/** An item of the menu above the grid. */
export type MenuItem = "about" | "channels" | "settings" | "signOut" | "exit";

/**
 * Whether the menu is the Fire's Channels / Settings / Exit (Settings opens the sheet whose Account row holds Sign out: `GuideMenuEntry` and
 * `SettingsRow.SignOut`, 94c4c413). `false` is the revert: Channels / Sign out / Exit.
 */
export const GUIDE_SETTINGS_MENU = true;

/** The menu's items, left to right, for the switch's value. */
export function menuItemsOf(
  settingsMenu: boolean,
  withAbout: boolean = false,
): readonly MenuItem[] {
  const items: readonly MenuItem[] = settingsMenu
    ? ["channels", "settings", "exit"]
    : ["channels", "signOut", "exit"];
  // The focused channel's own properties come first, with a grid only (Fire `GuideMenuEntry.About`).
  return withAbout ? ["about", ...items] : items;
}

/** The menu's items, left to right. */
export const MENU_ITEMS: readonly MenuItem[] = menuItemsOf(GUIDE_SETTINGS_MENU);

type Direction = "up" | "down" | "left" | "right";

export interface GuideFocus {
  readonly row: number;
  readonly cellIndex: number;
  /** The time Up and Down keep. */
  readonly anchorMs: number;
}

export interface GuideNavState {
  /** Null when no row has a cell. */
  readonly focus: GuideFocus | null;
  /** The focus is on the channel column of `focus.row` rather than its cell. */
  readonly onChannel: boolean;
  /** The info of a later programme is open (Select on it; only with `GUIDE_SELECT_LIKE_FIRE` off, see `selectOutcome`); Back closes it first. */
  readonly infoOpen: boolean;
  /** Left edge of the visible time range, a whole number of half hours from the window start. */
  readonly viewportStartMs: number;
  readonly firstRow: number;
  /** The focused menu item's index while the focus is on the menu row, else null. */
  readonly menu: number | null;
  /**
   * The menu row was reached by the Back ladder rather than the Menu key (the reference's `menuByBack`): Back there leaves
   * the guide; on a row the Menu key opened, Back closes it. Only meaningful while `menu` is not null.
   */
  readonly menuByBack: boolean;
}

export type GuideEffect =
  | { readonly type: "tune"; readonly channelNumber: number }
  | { readonly type: "menu"; readonly item: MenuItem }
  | { readonly type: "close" };

export interface GuideNavContext {
  readonly nowMs: number;
  /** How much time the grid shows at once; the reference's is two hours (Fire `GUIDE_VIEWPORT_SPAN`). */
  readonly viewportSpanMs: number;
  readonly visibleRows: number;
  /** The channel number the picture is playing, where Back returns to; null when unknown. */
  readonly currentChannel: number | null;
  /**
   * The time a break must last on the grid to be a focus stop (reference `narrowBreakBelowMs`): a shorter one is drawn
   * too narrow for its label, and Left, Right, Up and Down pass it by (`isNarrowBreak`). The screen sets it from its
   * geometry; absent or 0, every break is a stop.
   */
  readonly narrowBreakBelowMs?: number;
  /** A test seam: absent, `GUIDE_SELECT_LIKE_FIRE`. */
  readonly selectLikeFire?: boolean;
  /** The menu's items (`GUIDE_SETTINGS_MENU`); absent, `MENU_ITEMS`. */
  readonly menuItems?: readonly MenuItem[];
}

export interface GuideNavResult {
  readonly state: GuideNavState;
  readonly effect: GuideEffect | null;
}

export const DEFAULT_VIEWPORT_SPAN_MS = 120 * 60 * 1000;

/**
 * What OK does on a cell, as the Fire's `GuideViewModel.selectCell` does it (94c4c413, GuideViewModel.kt:546-555): a programme cell tunes
 * its channel at any time (a later one, one that has ended but is still on the grid), and any other cell (a slate, a break, an
 * unavailable programme) tunes only while it is on air. `false` is the build-time revert (not a runtime switch): the earlier Vega rule,
 * where only a programme on air tunes, a later programme opens its info (a Vega addition the Fire does not have: its panel shows the
 * focused cell by itself) and every other cell does nothing. The info state (`infoOpen`, its border and "Back  Close" hint in Guide.tsx,
 * its step in the Back ladder) is kept only for that revert; it cannot be reached with this `true`.
 */
export const GUIDE_SELECT_LIKE_FIRE = true;

export type SelectOutcome = "tune" | "info" | "none";

/** What OK does on `cell` at `nowMs`: the one rule the key (`reduce`) and the hint line (`selectHint`) both read. */
export function selectOutcome(
  cell: GuideCell,
  nowMs: number,
  likeFire: boolean,
): SelectOutcome {
  const onAir = onAirAt(cell, nowMs);
  if (likeFire) return cell.kind === "programme" || onAir ? "tune" : "none";
  if (cell.kind !== "programme") return "none";
  if (onAir) return "tune";
  return cell.startMs > nowMs ? "info" : "none";
}

/**
 * The hint row under the details of a focused cell, as pairs (Fire `GuideScreen` hint pairs, drawn by `KeyHintRow`): what OK does there
 * (from `selectOutcome`), Left where it reaches the channel column (`toChannel`), Back, and the Menu pair.
 */
export function selectHint(
  cell: GuideCell,
  nowMs: number,
  likeFire: boolean,
  back: BackLabel = "Close",
  toChannel: boolean = false,
): KeyHintPair[] {
  const out = [
    ...(toChannel ? [{ key: "\u25C2", action: ABOUT_HINT }] : []),
    backHint(back),
    ...menuHint(back),
  ];
  switch (selectOutcome(cell, nowMs, likeFire)) {
    case "tune":
      // The Fire's hints: "Watch" on a cell on air, "Watch channel" on a programme that has not begun or is over.
      return [okHint(onAirAt(cell, nowMs) ? "Watch" : "Watch channel"), ...out];
    case "info":
      return [okHint("Info"), ...out];
    case "none":
      return out;
  }
}

/**
 * The hint row on the channel column (Fire `HintRow`, `onChannel`): OK opens About (not under Family Mode), the way out is Right (or
 * Back), then Menu.
 */
export function channelHint(
  back: BackLabel,
  familyMode: boolean,
): KeyHintPair[] {
  return [
    ...(familyMode ? [] : [okHint(ABOUT_HINT)]),
    { key: "▸", action: back },
    ...menuHint(back),
  ];
}

const ABOUT_HINT = "About this channel";

// The cell Left goes to from `from`, passing over narrow breaks; -1 when only those (or nothing) come before: the channel column.
function stopBefore(
  cells: readonly GuideCell[],
  model: GuideModel,
  from: number,
  belowMs: number,
): number {
  let i = from - 1;
  while (i >= 0 && isNarrowBreak(model, cells[i], belowMs)) i--;
  return i;
}

/** Whether Left from the focused cell goes to the channel column (Fire `leftGoesToChannel`): the hint row says so. */
export function leftGoesToChannel(
  model: GuideModel,
  state: GuideNavState,
  ctx: GuideNavContext,
): boolean {
  const focus = state.focus;
  return (
    focus !== null &&
    state.menu === null &&
    !state.onChannel &&
    stopBefore(
      model.rows[focus.row].cells,
      model,
      focus.cellIndex,
      ctx.narrowBreakBelowMs ?? 0,
    ) < 0
  );
}

/**
 * The Menu key's pair at the end of the hint row, as the Fire's `showsMenuHint` (GuideHints.kt): not in the menu, and not when Back
 * already says "Open the menu". "Close" is the revert's label (`GUIDE_BACK_LABEL` off), which has no Menu pair.
 */
export function menuHint(back: BackLabel): KeyHintPair[] {
  return back === "Exit live TV" ||
    back === "To what's playing" ||
    back === "Back to programmes"
    ? [{ key: "Menu", action: "Open the menu" }]
    : [];
}

/**
 * Whether the hint says what Back will do, as the Fire's does (94c4c413, GuideHints.kt `backHintOf`, strings.xml:29-37: "Exit live TV",
 * "To what's playing", "Open the menu", "Close the menu", "Back to programmes"). `false` is the revert: always "Close".
 */
export const GUIDE_BACK_LABEL = true;

/** What Back does from a state: the one ladder `reduce` carries out and the hint line words (`backLabelOf`). */
export type BackOutcome =
  | "exit"
  | "closeMenu"
  | "closeInfo"
  | "leaveChannel"
  | "toPlaying"
  | "openMenu";

/**
 * What Back does from `state`, following the reference's ladder: from the menu row, close it when the Menu key opened it and leave the guide
 * (live TV) when Back did; with the earlier select rule's info open, close it; from the channel column, back to the programmes; away from
 * the playing channel's cell, to it; otherwise (on it, or with no playing cell) open the menu row on Exit.
 */
export function backOutcome(
  model: GuideModel,
  state: GuideNavState,
  ctx: GuideNavContext,
): BackOutcome {
  if (state.menu !== null) return state.menuByBack ? "exit" : "closeMenu";
  if (state.infoOpen) return "closeInfo";
  if (state.onChannel) return "leaveChannel";
  const playing = playingFocus(model, ctx.currentChannel, ctx.nowMs);
  const focus = state.focus;
  if (
    playing !== null &&
    focus !== null &&
    (focus.row !== playing.row || focus.cellIndex !== playing.cellIndex)
  ) {
    return "toPlaying";
  }
  return "openMenu";
}

/** The hint's words for Back (the Fire's strings, `strings.xml:29-37`; "Close" is the earlier hint, and the info's). */
export type BackLabel =
  | "Exit live TV"
  | "Close the menu"
  | "Close"
  | "Back to programmes"
  | "To what's playing"
  | "Open the menu";

/** What Back will do from `state`, in the Fire's words: `backOutcome` mapped to its label. */
export function backLabelOf(
  model: GuideModel,
  state: GuideNavState,
  ctx: GuideNavContext,
): BackLabel {
  switch (backOutcome(model, state, ctx)) {
    case "exit":
      return "Exit live TV";
    case "closeMenu":
      return "Close the menu";
    case "closeInfo":
      return "Close";
    case "leaveChannel":
      return "Back to programmes";
    case "toPlaying":
      return "To what's playing";
    case "openMenu":
      return "Open the menu";
  }
}

const onAirAt = (cell: GuideCell, ms: number): boolean =>
  cell.startMs <= ms && ms < cell.endMs;

/**
 * Whether `cell` is a break too narrow to be a focus stop: drawn on the grid as less than `belowMs` of time (from the
 * window start, as the grid draws it). Reference `isNarrowBreak`.
 */
export function isNarrowBreak(
  model: GuideModel,
  cell: GuideCell,
  belowMs: number,
): boolean {
  return (
    cell.kind === "break" &&
    cell.endMs - Math.max(cell.startMs, model.startMs) < belowMs
  );
}

// A narrow break is not a stop: from `landed`, the cell itself when it is a stop, else the first stop after it, else the
// last stop before it (it ends the row), else it after all (reference `moveVertically`).
function stopNear(
  model: GuideModel,
  cells: readonly GuideCell[],
  landed: number,
  belowMs: number,
): number {
  const stop = (i: number) => !isNarrowBreak(model, cells[i], belowMs);
  if (stop(landed)) return landed;
  for (let i = landed + 1; i < cells.length; i++) if (stop(i)) return i;
  for (let i = landed - 1; i >= 0; i--) if (stop(i)) return i;
  return landed;
}

function cellIndexAt(cells: readonly GuideCell[], ms: number): number {
  const inside = cells.findIndex((c) => onAirAt(c, ms));
  if (inside >= 0) {
    return inside;
  }
  // Else the last cell that starts before ms, else the last cell (as the reference does).
  let before = -1;
  cells.forEach((c, i) => {
    if (c.startMs <= ms) {
      before = i;
    }
  });
  return before >= 0 ? before : cells.length - 1;
}

/** The cell on air now on `channel`'s row, as a focus; null when the channel or its cell is missing. */
function playingFocus(
  model: GuideModel,
  channel: number | null,
  nowMs: number,
): GuideFocus | null {
  const row = model.rows.findIndex(
    (r) => r.channelNumber === channel && r.cells.length > 0,
  );
  if (row < 0) {
    return null;
  }
  const cells = model.rows[row].cells;
  const cellIndex = cells.findIndex((c) => onAirAt(c, nowMs));
  return cellIndex < 0
    ? null
    : { row, cellIndex, anchorMs: cells[cellIndex].startMs };
}

/** The fewest whole slots from the window start to move `start` so `timeMs` falls in `[start, start + span)`. */
function revealing(
  timeMs: number,
  origin: number,
  start: number,
  span: number,
): number {
  if (timeMs < start) {
    return origin + Math.floor((timeMs - origin) / SLOT_MS) * SLOT_MS;
  }
  if (timeMs >= start + span) {
    return (
      start + (Math.floor((timeMs - span - start) / SLOT_MS) + 1) * SLOT_MS
    );
  }
  return start;
}

/** Reference `viewportStartFor`. A null direction is a (re)build: it moves the range as Left and Right do. */
export function viewportStartFor(
  model: GuideModel,
  focus: GuideFocus,
  viewportStartMs: number,
  direction: Direction | null,
  spanMs: number,
): number {
  const origin = model.startMs;
  const start = Math.max(viewportStartMs, origin);
  const cell = model.rows[focus.row]?.cells[focus.cellIndex];
  if (cell === undefined) {
    return start;
  }
  const cellStart = Math.max(cell.startMs, origin);
  const cellEnd = Math.max(cell.endMs, cellStart + 1);
  const anchor = Math.max(focus.anchorMs, origin);
  if (cellEnd > start && cellStart < start + spanMs) {
    return start;
  }
  if (direction === null || direction === "left" || direction === "right") {
    return origin + Math.floor((cellStart - origin) / SLOT_MS) * SLOT_MS;
  }
  if (cellStart <= anchor && anchor < cellEnd) {
    return revealing(anchor, origin, start, spanMs);
  }
  if (cellEnd <= start) {
    return revealing(Math.max(cellEnd - 1, origin), origin, start, spanMs);
  }
  return revealing(cellStart, origin, start, spanMs);
}

/** Reference `firstVisibleRowFor`: the focused row stays visible, scrolling one row at a time. */
export function firstRowFor(
  focusRow: number,
  firstRow: number,
  visibleRows: number,
  rowCount: number,
): number {
  const last = Math.max(0, rowCount - visibleRows);
  let first = firstRow;
  if (focusRow < firstRow) {
    first = focusRow;
  } else if (focusRow >= firstRow + visibleRows) {
    first = focusRow - visibleRows + 1;
  }
  return Math.min(Math.max(first, 0), last);
}

function withFocus(
  model: GuideModel,
  state: GuideNavState,
  focus: GuideFocus,
  direction: Direction | null,
  ctx: GuideNavContext,
): GuideNavState {
  return {
    ...state,
    focus,
    infoOpen: false,
    viewportStartMs: viewportStartFor(
      model,
      focus,
      state.viewportStartMs,
      direction,
      ctx.viewportSpanMs,
    ),
    firstRow: firstRowFor(
      focus.row,
      state.firstRow,
      ctx.visibleRows,
      model.rows.length,
    ),
  };
}

// The grid as it is when it opens, or when Back returns to the playing cell: the window start at the left, the focused
// row at the top (the reference's `showPlaying`).
function opened(
  model: GuideModel,
  focus: GuideFocus,
  ctx: GuideNavContext,
): GuideNavState {
  return {
    focus,
    onChannel: false,
    infoOpen: false,
    viewportStartMs: viewportStartFor(
      model,
      focus,
      model.startMs,
      null,
      ctx.viewportSpanMs,
    ),
    firstRow: Math.min(
      focus.row,
      Math.max(0, model.rows.length - ctx.visibleRows),
    ),
    menu: null,
    menuByBack: false,
  };
}

/**
 * The state on a rebuilt model (the clock moved, or the next day arrived), as Fire's `commit`: focus stays on its
 * programme, or on the cell that now holds its time when that one has gone; one on a programme that was on at
 * `previousNowMs` and has ended goes to what is on now in its row. The range follows the window's start unless the
 * viewer has scrolled away from it. The same object when nothing moves. Rows are matched by channel, so a lineup
 * change under the open guide keeps the focus on its channel, the channel column and the menu; a focused channel
 * that has gone, or has nothing to show, puts the focus where the guide would open.
 */
export function rebuiltState(
  old: GuideModel,
  state: GuideNavState,
  next: GuideModel,
  ctx: GuideNavContext,
  previousNowMs: number,
): GuideNavState {
  const sameRows =
    old.rows.length === next.rows.length &&
    old.rows.every((row, i) => row.channelId === next.rows[i].channelId);
  const focus = state.focus;
  if (focus === null && sameRows) return state;
  const channelId = focus === null ? undefined : old.rows[focus.row]?.channelId;
  const row = next.rows.findIndex((r) => r.channelId === channelId);
  const was =
    focus === null ? undefined : old.rows[focus.row]?.cells[focus.cellIndex];
  const cells = next.rows[row]?.cells ?? [];
  if (focus === null || was === undefined || cells.length === 0)
    return {
      ...initialState(next, ctx),
      menu: state.menu,
      menuByBack: state.menuByBack,
    };
  let cellIndex = cells.findIndex((c) => c.startMs === was.startMs);
  let anchorMs = focus.anchorMs;
  if (cellIndex < 0) {
    anchorMs = Math.max(anchorMs, next.startMs, ctx.nowMs);
    cellIndex = cellIndexAt(cells, anchorMs);
  }
  if (onAirAt(was, previousNowMs) && was.endMs <= ctx.nowMs) {
    const onNow = cells.findIndex((c) => onAirAt(c, ctx.nowMs));
    if (onNow >= 0) {
      cellIndex = onNow;
      anchorMs = Math.max(cells[onNow].startMs, next.startMs, ctx.nowMs);
    }
  }
  const moved = cells[cellIndex].startMs !== was.startMs;
  const target =
    !moved && row === focus.row && cellIndex === focus.cellIndex
      ? focus
      : { row, cellIndex, anchorMs };
  const scrolled = state.viewportStartMs !== old.startMs;
  const viewportStartMs = viewportStartFor(
    next,
    target,
    scrolled ? Math.max(state.viewportStartMs, next.startMs) : next.startMs,
    null,
    ctx.viewportSpanMs,
  );
  const firstRow = firstRowFor(
    row,
    state.firstRow,
    ctx.visibleRows,
    next.rows.length,
  );
  if (
    target === focus &&
    viewportStartMs === state.viewportStartMs &&
    firstRow === state.firstRow
  )
    return state;
  return {
    ...state,
    focus: target,
    firstRow,
    viewportStartMs,
    infoOpen: state.infoOpen && !moved,
  };
}

/** Where the guide opens: the playing channel's cell on air now, else the first row with cells. */
export function initialState(
  model: GuideModel,
  ctx: GuideNavContext,
): GuideNavState {
  const playing = playingFocus(model, ctx.currentChannel, ctx.nowMs);
  if (playing !== null) {
    return opened(model, playing, ctx);
  }
  const row = model.rows.findIndex((r) => r.cells.length > 0);
  if (row < 0) {
    return {
      focus: null,
      onChannel: false,
      infoOpen: false,
      viewportStartMs: model.startMs,
      firstRow: 0,
      menu: null,
      menuByBack: false,
    };
  }
  const cells = model.rows[row].cells;
  const cellIndex = Math.max(
    cells.findIndex((c) => onAirAt(c, ctx.nowMs)),
    0,
  );
  return opened(
    model,
    { row, cellIndex, anchorMs: cells[cellIndex].startMs },
    ctx,
  );
}

// Up/Down: the next row (wrapping) that has cells, at the cell holding the anchor. The anchor is never earlier than
// the window start or now. Stays put when no other row has cells.
function moveVertically(
  model: GuideModel,
  state: GuideNavState,
  focus: GuideFocus,
  step: 1 | -1,
  ctx: GuideNavContext,
): GuideNavState {
  const count = model.rows.length;
  for (let i = 1; i < count; i++) {
    const row = (((focus.row + step * i) % count) + count) % count;
    const cells = model.rows[row].cells;
    if (cells.length === 0) {
      continue;
    }
    const anchorMs = Math.max(focus.anchorMs, model.startMs, ctx.nowMs);
    const cellIndex = stopNear(
      model,
      cells,
      cellIndexAt(cells, anchorMs),
      ctx.narrowBreakBelowMs ?? 0,
    );
    const next = { row, cellIndex, anchorMs };
    return withFocus(model, state, next, step === 1 ? "down" : "up", ctx);
  }
  return state;
}

export function reduce(
  model: GuideModel,
  state: GuideNavState,
  key: GuideKey,
  ctx: GuideNavContext,
): GuideNavResult {
  const focus = state.focus;
  const stay: GuideNavResult = { state, effect: null };

  if (state.menu !== null) {
    // The focus is on the menu sheet's entries (Channels / Settings / Exit, as the Fire's; see `GUIDE_SETTINGS_MENU`): Up and Down move between
    // them and stop at the ends, Left and Right do nothing (the Fire's menu sheet, `GuideViewModel`), and the sheet is left by Back, the Menu key
    // or Select on an entry, never by a direction.
    const menu = state.menu;
    switch (key) {
      case "up":
        return {
          state: { ...state, menu: Math.max(menu - 1, 0) },
          effect: null,
        };
      case "down":
        return {
          state: {
            ...state,
            menu: Math.min(menu + 1, (ctx.menuItems ?? MENU_ITEMS).length - 1),
          },
          effect: null,
        };
      case "back":
        // A sheet the Menu key opened is closed by Back, the focus where it was (the reference: Back in a sheet the Menu key
        // opened closes it). One the Back ladder opened is its last step: out of the guide (the caller leaves live TV).
        return backOutcome(model, state, ctx) === "exit"
          ? { state, effect: { type: "close" } }
          : { state: { ...state, menu: null }, effect: null };
      case "menu":
        // The Menu key closes what it opened (the reference's menu sheet), back on the grid at the same focus.
        return { state: { ...state, menu: null }, effect: null };
      case "select":
        return {
          state,
          effect: { type: "menu", item: (ctx.menuItems ?? MENU_ITEMS)[menu] },
        };
      default:
        // Left and Right do nothing while the sheet is focused.
        return stay;
    }
  }

  const cell =
    focus === null ? undefined : model.rows[focus.row]?.cells[focus.cellIndex];

  if (key === "menu") {
    // The Menu key opens the menu row on its first item, over whatever the grid shows (the reference's menu sheet).
    return {
      state: {
        ...state,
        menu: 0,
        menuByBack: false,
        infoOpen: false,
        onChannel: false,
      },
      effect: null,
    };
  }

  if (key === "back") {
    // The ladder (reference `back()`), as `backOutcome` says it: info, then the channel column, then the playing cell, then the menu row on
    // Exit, then out.
    switch (backOutcome(model, state, ctx)) {
      case "closeInfo":
        return { state: { ...state, infoOpen: false }, effect: null };
      case "leaveChannel":
        return { state: { ...state, onChannel: false }, effect: null };
      case "toPlaying": {
        const playing = playingFocus(model, ctx.currentChannel, ctx.nowMs);
        return playing === null
          ? stay
          : { state: opened(model, playing, ctx), effect: null };
      }
      default:
        return {
          state: {
            ...state,
            menu: (ctx.menuItems ?? MENU_ITEMS).length - 1,
            menuByBack: true,
          },
          effect: null,
        };
    }
  }

  if (focus === null || cell === undefined || state.infoOpen) {
    // Nothing to focus, or the info is open: only Back (above) does anything.
    return stay;
  }

  switch (key) {
    case "left": {
      if (state.onChannel) {
        return stay;
      }
      // Left passes over narrow breaks; with only narrow breaks (or nothing) before the focus, it reaches the channel.
      const cells = model.rows[focus.row].cells;
      const cellIndex = stopBefore(
        cells,
        model,
        focus.cellIndex,
        ctx.narrowBreakBelowMs ?? 0,
      );
      if (cellIndex < 0) {
        return { state: { ...state, onChannel: true }, effect: null };
      }
      const anchorMs = cells[cellIndex].startMs;
      const next = { ...focus, cellIndex, anchorMs };
      return {
        state: withFocus(model, state, next, "left", ctx),
        effect: null,
      };
    }
    case "right": {
      if (state.onChannel) {
        return { state: { ...state, onChannel: false }, effect: null };
      }
      // Right passes over narrow breaks and stays put when only narrow breaks (or nothing) follow.
      const cells = model.rows[focus.row].cells;
      const below = ctx.narrowBreakBelowMs ?? 0;
      let cellIndex = focus.cellIndex + 1;
      while (
        cellIndex < cells.length &&
        isNarrowBreak(model, cells[cellIndex], below)
      ) {
        cellIndex++;
      }
      if (cellIndex >= cells.length) {
        return stay;
      }
      const anchorMs = cells[cellIndex].startMs;
      const next = { ...focus, cellIndex, anchorMs };
      return {
        state: withFocus(model, state, next, "right", ctx),
        effect: null,
      };
    }
    case "up":
    case "down": {
      // On the channel column the focus stays on the column while it moves between channels.
      const moved = moveVertically(
        model,
        state,
        focus,
        key === "down" ? 1 : -1,
        ctx,
      );
      return { state: { ...moved, onChannel: state.onChannel }, effect: null };
    }
    default: {
      const likeFire = ctx.selectLikeFire ?? GUIDE_SELECT_LIKE_FIRE;
      const tune: GuideNavResult = {
        state,
        effect: {
          type: "tune",
          channelNumber: model.rows[focus.row].channelNumber,
        },
      };
      if (state.onChannel) {
        // The About entry's effect (Fire `OpenChannelProperties`): the caller's Family Mode lock covers both.
        return { state, effect: { type: "menu", item: "about" } };
      }
      switch (selectOutcome(cell, ctx.nowMs, likeFire)) {
        case "tune":
          return tune;
        case "info":
          return { state: { ...state, infoOpen: true }, effect: null };
        case "none":
          return stay;
      }
    }
  }
}
