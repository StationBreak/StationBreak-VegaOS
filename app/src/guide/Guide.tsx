import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  BackHandler,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useTVEventHandler } from "@amazon-devices/react-native-kepler";
import type { ChannelDay } from "@stationbreak/core/src/engine/lineup/channelDays";
import { detailsOf, formatClock, keyOf } from "./guideDetails";
import {
  buildGuideModel,
  floorToSlot,
  SLOT_MS,
  STATION_BREAK,
  type GuideCell,
  type GuideModel,
  type ProgramInfo,
} from "./guideModel";
import {
  DEFAULT_VIEWPORT_SPAN_MS,
  initialState,
  reduce,
  type GuideKey,
  type GuideNavContext,
  type GuideNavState,
} from "./guideNav";

// The programme guide drawn over live TV (issue #10; reference feature/guide, spec 17). Focus is model-driven
// (guideNav.ts), not native focus search: one key handler, one focused cell, so focus cannot jump to a cell that is
// not mounted. Only `VISIBLE_ROWS` rows and the cells that overlap the visible time range are mounted, so a library
// with dozens of channels costs the same as one with five. The picture shows through: the scrim is translucent and
// the top-right corner is left clear, as in the reference's layout (spec 17 decision 6).
//
// The window is fixed when the guide opens (the half hour holding `nowMs` then); `nowMs` afterwards only moves the
// now-line and the status text. Sizes are written for a 1920-wide screen and scaled by the real width.

export const VISIBLE_ROWS = 5;
const DESIGN_WIDTH = 1920;
/**
 * The width, in design pixels, below which a cell shows no label: the reference's `CompactBelow` (48 dp, which is
 * 96 px on a 1920-pixel-wide screen). A break narrower than it is not a focus stop either (`narrowBreakBelowMs`).
 */
const COMPACT_BELOW = 96;

export interface GuideProps {
  /** Each channel's day containing the window start (`channelDays`). */
  readonly days: readonly ChannelDay[];
  /** The days that follow, for a window that crosses the broadcast-day boundary. */
  readonly nextDays?: readonly ChannelDay[];
  /** The time of the now-line; the caller ticks it (the reference ticks each minute). */
  readonly nowMs: number;
  readonly describe: (itemId: string) => ProgramInfo | null;
  /** The channel the picture is playing: where the guide opens and where Back first returns. */
  readonly currentChannel?: number | null;
  readonly hours?: number;
  readonly onTune: (channelNumber: number) => void;
  readonly onClose: () => void;
}

const COLOURS = {
  scrim: "rgba(8, 10, 18, 0.82)",
  panel: "rgba(8, 10, 18, 0.9)",
  cell: "rgba(255, 255, 255, 0.14)",
  cellSlate: "rgba(255, 255, 255, 0.06)",
  focus: "#FF9F1C",
  ring: "#FFFFFF",
  text: "#FFFFFF",
  dim: "#C9CDD6",
  now: "#FF4D4D",
  line: "rgba(255, 255, 255, 0.25)",
};

interface Layout {
  readonly s: (px: number) => number;
  readonly channelWidth: number;
  readonly gridWidth: number;
  readonly rowHeight: number;
}

function layoutFor(width: number): Layout {
  const s = (px: number) => Math.round((px * width) / DESIGN_WIDTH);
  const margin = s(80);
  const channelWidth = s(300);
  return {
    s,
    channelWidth,
    gridWidth: width - 2 * margin - channelWidth,
    rowHeight: s(88),
  };
}

function CellView(props: {
  cell: GuideCell;
  focused: boolean;
  viewportStartMs: number;
  spanMs: number;
  layout: Layout;
}) {
  const { cell, focused, viewportStartMs, spanMs, layout } = props;
  const { s, gridWidth, rowHeight } = layout;
  const from = Math.max(cell.startMs, viewportStartMs);
  const to = Math.min(cell.endMs, viewportStartMs + spanMs);
  const left = ((from - viewportStartMs) / spanMs) * gridWidth;
  const width = ((to - from) / spanMs) * gridWidth - s(6);
  const compact = width < s(COMPACT_BELOW);
  const label = compact
    ? ""
    : cell.kind === "slate"
      ? `Off air until ${formatClock(cell.endMs)}`
      : cell.kind === "break"
        ? STATION_BREAK.toUpperCase()
        : (cell.title ?? "Unavailable");
  // An arrow where the cell carries on past the edge of what is shown, so it is not mistaken for a short cell.
  const before = cell.startMs < viewportStartMs ? "◀ " : "";
  const after = cell.endMs > viewportStartMs + spanMs ? " ▶" : "";
  return (
    <View
      style={[
        styles.cell,
        {
          left,
          width: Math.max(width, s(8)),
          height: rowHeight - s(8),
          borderRadius: s(8),
          borderWidth: focused ? s(6) : s(1),
          borderColor: focused ? COLOURS.ring : COLOURS.line,
          backgroundColor: focused
            ? COLOURS.focus
            : cell.kind === "programme"
              ? COLOURS.cell
              : COLOURS.cellSlate,
        },
      ]}
    >
      <Text
        numberOfLines={1}
        style={{
          fontSize: s(34),
          fontWeight: focused ? "800" : "500",
          color: focused ? "#101010" : COLOURS.text,
          fontStyle: cell.kind === "programme" ? "normal" : "italic",
        }}
      >
        {before}
        {label}
        {after}
      </Text>
    </View>
  );
}

export function Guide(props: GuideProps) {
  const { days, nextDays, nowMs, describe, onTune, onClose } = props;
  const { width } = useWindowDimensions();
  const layout = useMemo(() => layoutFor(width), [width]);
  const { s } = layout;
  const spanMs = DEFAULT_VIEWPORT_SPAN_MS;

  const origin = useRef(floorToSlot(nowMs)).current;
  const model: GuideModel = useMemo(
    () =>
      buildGuideModel({
        days,
        nextDays,
        nowMs,
        startMs: origin,
        hours: props.hours,
        describe,
      }),
    // `nowMs` only picks the start, which is fixed in `origin`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [days, nextDays, origin, props.hours, describe],
  );

  const ctx: GuideNavContext = useMemo(
    () => ({
      nowMs,
      viewportSpanMs: spanMs,
      visibleRows: VISIBLE_ROWS,
      currentChannel: props.currentChannel ?? null,
      // The time the unlabelled width stands for on the grid: a break shorter than it is passed over.
      narrowBreakBelowMs: (s(COMPACT_BELOW) / layout.gridWidth) * spanMs,
    }),
    [nowMs, spanMs, props.currentChannel, s, layout.gridWidth],
  );

  const [nav, setNav] = useState<{ model: GuideModel; state: GuideNavState }>(
    () => ({ model, state: initialState(model, ctx) }),
  );
  // A rebuilt model (new days) invalidates the indices: open afresh on it.
  const current =
    nav.model === model ? nav : { model, state: initialState(model, ctx) };
  const latest = useRef(current);
  latest.current = current;
  const latestCtx = useRef(ctx);
  latestCtx.current = ctx;

  const press = useCallback(
    (key: GuideKey) => {
      const { model: m, state } = latest.current;
      const result = reduce(m, state, key, latestCtx.current);
      latest.current = { model: m, state: result.state };
      setNav(latest.current);
      if (result.effect?.type === "tune") {
        onTune(result.effect.channelNumber);
      } else if (result.effect?.type === "close") {
        onClose();
      }
    },
    [onTune, onClose],
  );

  // D-pad and Select from the remote. Only a press counts, not the release (eventKeyAction 1).
  useTVEventHandler((event) => {
    const key = keyOf(event.eventType);
    if (key !== null && key !== "back" && event.eventKeyAction !== 1) {
      press(key);
    }
  });
  // Back goes through the platform's back handler, which this consumes so the app does not exit under the guide.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      press("back");
      return true;
    });
    return () => sub.remove();
  }, [press]);

  const { state } = current;
  const focus = state.focus;
  const focusedRow = focus === null ? undefined : model.rows[focus.row];
  const focusedCell = focusedRow?.cells[focus?.cellIndex ?? -1];
  const details =
    focusedRow !== undefined && focusedCell !== undefined
      ? detailsOf(focusedRow, focusedCell, nowMs)
      : null;

  const rows = model.rows.slice(state.firstRow, state.firstRow + VISIBLE_ROWS);
  const ticks: number[] = [];
  for (
    let t = state.viewportStartMs;
    t < state.viewportStartMs + spanMs;
    t += SLOT_MS
  ) {
    ticks.push(t);
  }
  const nowX = ((nowMs - state.viewportStartMs) / spanMs) * layout.gridWidth;
  const nowVisible = nowX >= 0 && nowX <= layout.gridWidth;

  return (
    <View style={styles.fill} accessible={false}>
      <View style={[styles.top, { padding: s(80), paddingBottom: s(24) }]}>
        <View
          style={[
            styles.details,
            {
              width: "58%",
              padding: s(32),
              borderRadius: s(12),
              borderWidth: state.infoOpen ? s(6) : 0,
              borderColor: COLOURS.ring,
            },
          ]}
          aria-live="polite"
        >
          {details === null ? (
            <Text style={{ fontSize: s(44), color: COLOURS.text }}>
              Nothing is scheduled
            </Text>
          ) : (
            <>
              <Text
                numberOfLines={2}
                style={{
                  fontSize: s(56),
                  fontWeight: "800",
                  color: COLOURS.text,
                }}
              >
                {details.title}
              </Text>
              {details.episode !== null && (
                <Text
                  numberOfLines={1}
                  style={{ fontSize: s(36), color: COLOURS.text }}
                >
                  {details.episode}
                </Text>
              )}
              <Text
                style={{
                  fontSize: s(36),
                  color: COLOURS.dim,
                  marginTop: s(12),
                }}
              >
                {details.channel}
              </Text>
              <Text style={{ fontSize: s(36), color: COLOURS.text }}>
                {details.time} · {details.status}
              </Text>
              {details.meta !== null && (
                <Text style={{ fontSize: s(32), color: COLOURS.dim }}>
                  {details.meta}
                </Text>
              )}
              <Text
                style={{
                  fontSize: s(30),
                  color: COLOURS.dim,
                  marginTop: s(16),
                }}
              >
                {state.infoOpen
                  ? "Back  Close"
                  : state.onChannel
                    ? "OK  Watch  ·  Right  Programmes"
                    : details.onAir
                      ? "OK  Watch  ·  Back  Close"
                      : focusedCell?.kind === "programme"
                        ? "OK  Info  ·  Back  Close"
                        : "Back  Close"}
              </Text>
            </>
          )}
        </View>
      </View>

      <View
        style={[
          styles.grid,
          { paddingHorizontal: s(80), paddingVertical: s(24) },
        ]}
      >
        <View style={[styles.header, { height: s(56) }]}>
          <View style={{ width: layout.channelWidth }} />
          <View style={{ width: layout.gridWidth }}>
            {ticks.map((t) => (
              <Text
                key={t}
                style={[
                  styles.tick,
                  {
                    left:
                      ((t - state.viewportStartMs) / spanMs) * layout.gridWidth,
                    fontSize: s(32),
                  },
                ]}
              >
                {formatClock(t)}
              </Text>
            ))}
          </View>
        </View>
        <View>
          {rows.map((row, i) => {
            const rowIndex = state.firstRow + i;
            const rowFocused = focus?.row === rowIndex;
            const channelFocused = rowFocused && state.onChannel;
            return (
              <View
                key={row.channelId}
                style={[styles.row, { height: layout.rowHeight }]}
              >
                <View
                  style={[
                    styles.channel,
                    {
                      width: layout.channelWidth - s(12),
                      height: layout.rowHeight - s(8),
                      borderRadius: s(8),
                      borderWidth: channelFocused ? s(6) : 0,
                      borderColor: COLOURS.ring,
                      backgroundColor: channelFocused
                        ? COLOURS.focus
                        : "transparent",
                    },
                  ]}
                >
                  <Text
                    numberOfLines={1}
                    style={{
                      fontSize: s(34),
                      fontWeight: rowFocused ? "800" : "500",
                      color: channelFocused ? "#101010" : COLOURS.text,
                    }}
                  >
                    {row.channelNumber} {row.channelName}
                  </Text>
                </View>
                <View
                  style={{ width: layout.gridWidth, height: layout.rowHeight }}
                >
                  {row.cells
                    .map((cell, cellIndex) => ({ cell, cellIndex }))
                    .filter(
                      ({ cell }) =>
                        cell.endMs > state.viewportStartMs &&
                        cell.startMs < state.viewportStartMs + spanMs,
                    )
                    .map(({ cell, cellIndex }) => (
                      <CellView
                        key={cell.startMs}
                        cell={cell}
                        focused={
                          rowFocused &&
                          !state.onChannel &&
                          focus?.cellIndex === cellIndex
                        }
                        viewportStartMs={state.viewportStartMs}
                        spanMs={spanMs}
                        layout={layout}
                      />
                    ))}
                </View>
              </View>
            );
          })}
          {nowVisible && (
            <View
              pointerEvents="none"
              style={[
                styles.now,
                {
                  left: layout.channelWidth + nowX - s(2),
                  width: s(4),
                  backgroundColor: COLOURS.now,
                },
              ]}
            />
          )}
        </View>
        <Text style={{ fontSize: s(28), color: COLOURS.dim, marginTop: s(8) }}>
          {state.firstRow + 1}-{state.firstRow + rows.length} of{" "}
          {model.rows.length} channels
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { ...StyleSheet.absoluteFillObject, justifyContent: "space-between" },
  top: { flexDirection: "row" },
  details: { backgroundColor: COLOURS.panel },
  grid: { backgroundColor: COLOURS.scrim },
  header: { flexDirection: "row" },
  tick: {
    position: "absolute",
    top: 0,
    color: COLOURS.text,
    fontWeight: "600",
  },
  row: { flexDirection: "row", alignItems: "center" },
  channel: { justifyContent: "center", paddingHorizontal: 12, marginRight: 12 },
  cell: {
    position: "absolute",
    top: 4,
    justifyContent: "center",
    paddingHorizontal: 14,
  },
  now: { position: "absolute", top: 0, bottom: 0 },
});
