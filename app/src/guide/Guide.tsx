import {
  CELL_GAP,
  CELL_INSET,
  CELL_RADIUS,
  cellBox,
  CHEVRON_INSET,
  CHEVRON_ROOM,
  COMPACT_BELOW,
  ROW_HEIGHT,
  SECOND_LINE_FONT,
  secondLineOf,
  TEXT_INSET,
  timeX,
  TITLE_FONT,
  twoLinesFit,
} from "./guideCells";
import { playsLine, sheetWords } from "../channels/channelSheetText";
import {
  useNamedLibrary,
  type ReadLibraries,
} from "../channels/useNamedLibrary";
import type { ChannelLibrary } from "../channels/channelSources";
import { RunLabel } from "./RunLabel";
import { useRowRuns } from "./useRowRuns";
import { useTVEventHandler } from "@amazon-devices/react-native-kepler";
import { addBackListener, unlessOpening } from "../stan/openingGate";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import {
  Defs,
  LinearGradient,
  Path,
  Rect,
  Stop,
  Svg,
} from "@amazon-devices/react-native-svg";
import { Text } from "../layout/Text";
import { KeyHintRow } from "../layout/KeyHintRow";
import { backHint, type KeyHintPair } from "../layout/keyHints";
import { guideFigures, guideProse, guideText } from "../layout/typography";
import type { ChannelDay } from "@stationbreak/core";
import type { StarterCatalogView } from "@stationbreak/core";
import { channelPropertiesOf, StarterCatalog } from "@stationbreak/core";
import {
  channelIdentityOf,
  channelTagsOf,
  onNowNextLine,
  tagLineOf,
  type ChannelIdentity,
} from "./channelBox";
import { holdingsOfDay } from "./holdings";
import { HoldingsHours, HoldingsList } from "./HoldingsLines";
import type { ChannelHoldings } from "@stationbreak/core";
import { trace } from "../debugTrace";
import { scaleFor } from "../layout/designScale";
import { pictureRect } from "../layout/pictureRect";
import { sheetEdgeLine } from "../layout/fitLayout";
import { useSafeInsets } from "../layout/ScreenFitContext";
import {
  GUIDE_COLORS,
  INERT_ALPHA,
  SHEET_SCRIM,
  type GuideColors,
} from "../layout/guideTheme";
import { usePictureLabelCovered } from "./labelCover";
import { pictureLabelOf, type PictureLead } from "./pictureLabel";
import { useThemedStyles } from "../layout/useThemedStyles";
import {
  GuideColorsOverride,
  useGuideTheme,
} from "../layout/GuideThemeContext";
import { paletteFor, useGuidePalette } from "./guidePalette";
import { SET_LOOK } from "./setLook";
import { guideVertical } from "./guideInsets";
import type { Insets } from "../layout/screenFit";
import { ChannelMark } from "../marks/ChannelMark";
import {
  CHANNEL_COLUMN_WIDTH,
  ChannelTile,
  MARK_FONT,
  MARK_HEIGHT,
  MARK_WIDTH,
} from "./ChannelTile";
import { assignInitials } from "../marks/markInitials";
import {
  cellSpokenLabel,
  dayTimeText,
  detailsOf,
  formatClock,
  GUIDE_CLOCK,
  GUIDE_PANEL_WORDING,
  GUIDE_PLAYING_MARKER,
  tickText,
  NOW,
  spokenDetails,
  wordsOf,
  type GuideWords,
  type PanelWording,
  keyOf,
} from "./guideDetails";
import { useOkRepeat } from "./okRepeat";
import { monotonicMs } from "../input/quietGate";
import { WrapHold } from "./wrapHold";
import { Overview } from "./Overview";
import { panelTagsOf } from "./panelTags";
import { TagRow } from "./TagRow";
import { BandFlag } from "../layout/BandFlag";
import {
  bandFlagText,
  numberBandOf,
  stripeBandOf,
} from "../channels/channelsModel";
import { SpokenFocus } from "../layout/SpokenFocus";
import { PanelTitle } from "./PanelTitle";
import { PanelBody, type PanelSlot } from "./PanelBody";
import { ProgressLine } from "./ProgressLine";
import { TimeRow } from "./TimeRow";
import { FocusFill } from "./FocusFill";
import { useReducedMotion } from "../stan/useLoop";
import { MetaRow } from "./MetaRow";
import { ChannelLine } from "./ChannelLine";
import type { GuideLogos } from "./guideLogos";
import { useLogo } from "./useLogo";
import { useItemDetails, type LoadDetails } from "./useItemDetails";
import {
  buildGuideModel,
  type HeldAiring,
  DEFAULT_HOURS,
  floorToSlot,
  HOUR_MS,
  SLOT_MS,
  STATION_BREAK,
  type GuideCell,
  type GuideModel,
  type GuideRow,
  type ProgramInfo,
} from "./guideModel";
import {
  DEFAULT_VIEWPORT_SPAN_MS,
  GUIDE_SELECT_LIKE_FIRE,
  backLabelOf,
  GUIDE_BACK_LABEL,
  type BackLabel,
  menuHint,
  channelHint,
  leftGoesToChannel,
  selectHint,
  rebuiltState,
  initialState,
  reduce,
  type GuideKey,
  type GuideNavContext,
  type GuideNavState,
  GUIDE_SETTINGS_MENU,
  menuItemsOf,
  type MenuItem,
} from "./guideNav";
import { LOCKED_NOTE } from "../live/settingsSheet";

// The programme guide drawn over live TV (issue #10; reference feature/guide, spec 17). Focus is model-driven
// (guideNav.ts), not native focus search: one key handler, one focused cell, so focus cannot jump to a cell that is
// not mounted. Only `VISIBLE_ROWS` rows and the cells that overlap the visible time range are mounted, so a library
// with dozens of channels costs the same as one with five. The picture shows through: the scrim is translucent and
// the top-right corner is left clear, as in the reference's layout (spec 17 decision 6).
//
// The window is fixed when the guide opens (the half hour holding `nowMs` then); `nowMs` afterwards only moves the
// now-line and the status text. Sizes are written for a 1920-wide screen and scaled by the real width.

export const VISIBLE_ROWS = 5;

/** The focus outline of a programme cell: 2 dp. */
const FOCUS_OUTLINE = 4;

// Fire v1.0.0 `first_visit_title` and `first_visit_body`.
const FIRST_VISIT_TITLE = "Here are your channels";
const FIRST_VISIT_BODY =
  "Choose one to watch, or press OK to keep watching this one.";

export interface GuideProps {
  /** Each channel's day containing the window start (`channelDays`). */
  readonly days: readonly ChannelDay[];
  /** The days that follow, for a window that crosses the broadcast-day boundary. */
  readonly nextDays?: readonly ChannelDay[];
  /** The time of the now-line; the caller ticks it (the reference ticks each minute). */
  readonly nowMs: number;
  /** What the picture is playing, shown as that channel's now cell until it ends. Pass a stable object. */
  readonly held?: HeldAiring | null;
  readonly describe: (itemId: string) => ProgramInfo | null;
  /** The channel the picture is playing: where the guide opens and where Back first returns. */
  readonly currentChannel?: number | null;
  /** The live screen's word on the picture (`PictureLead`); undefined takes "Now playing" and the title from the guide's row. */
  readonly pictureLead?: PictureLead;
  readonly hours?: number;
  /** A test seam for what OK does on a cell (see `GUIDE_SELECT_LIKE_FIRE`): absent, the constant. */
  readonly selectLikeFire?: boolean;
  /** A test seam for `GUIDE_BACK_LABEL`: absent, the constant. */
  readonly backLabel?: boolean;
  /** A test seam for `GUIDE_PLAYING_MARKER`: absent, the constant. */
  readonly playingMarker?: boolean;
  /** A test seam for the panel's time wording (`GUIDE_PANEL_WORDING`, one switch each): absent fields, the constants. */
  readonly panelWording?: Partial<PanelWording>;
  /** A test seam for `GUIDE_CLOCK`: absent, the constant. */
  readonly showClock?: boolean;
  /** A test seam for `GUIDE_SETTINGS_MENU`: absent, the constant. */
  readonly settingsMenu?: boolean;
  readonly onTune: (channelNumber: number) => void;
  readonly onClose: () => void;
  /** Select on the menu row's Channels, Settings or (the switch off) Sign out. Exit there is `onClose`, the same as the Back ladder's end. */
  readonly onMenu?: (item: Exclude<MenuItem, "exit" | "about">) => void;
  /** About a channel: the menu's first row, or Select on the channel column. The caller shows its properties over the guide. */
  readonly onAbout?: (channelId: string) => void;
  /**
   * Menu items Family Mode has switched off (Fire `KIDS_LOCKED_ROWS`, the menu's Channels row): Select does nothing, and the focused one has
   * a line under it, "Turn off Family Mode first". Settings, where it is turned off, is never in it.
   */
  readonly lockedMenu?: readonly MenuItem[];
  /** A question is over the guide (the sign-out question): the guide takes no key, and leaves Back to the question. */
  readonly disabled?: boolean;
  /**
   * The first visit's note (Fire v1.0.0 `FirstVisitNote`) stands in the details panel's place, over the channel box too, until the first
   * key press, which dismisses it and then does its job. Read when the guide opens; `LiveScreen` sets it for the one guide it opens by itself.
   */
  readonly firstVisitNote?: boolean;
  /** Where today's broadcast day ends (ms). With `onNeedNextDay`: asked once when the guide's 6 h window reaches it. */
  readonly dayEndMs?: number;
  /** The guide's window reaches the end of today's day: the next day is wanted (it is slow to build, so only now). */
  readonly onNeedNextDay?: () => void;
  /** Asks the server for a programme's overview, genres and runtime once the focus rests on it (Fire's details panel); absent, the panel shows what the lineup holds. */
  readonly loadDetails?: LoadDetails;
  /** The details panel's logos (Fire `GuideLogos`): the logo of the focused programme stands for its title; absent, the text title always. */
  readonly logos?: GuideLogos;
  /** The library's names, for what a channel with no personality plays; absent, only what its day tells. */
  readonly library?: ChannelLibrary;
  /** Reads the server's names for its libraries, for a channel that plays a whole one. */
  readonly libraries?: ReadLibraries;
  /** The catalog the channel box reads a starter's personality and tags from; default `StarterCatalog`. */
  readonly catalog?: StarterCatalogView;
}

// Fire `LineGap`, 3 dp between the details panel's lines, in design pixels.
const PANEL_LINE_GAP = 6;

// The menu row's labels (the Fire's row: Channels, Settings, Exit; Sign out only with `GUIDE_SETTINGS_MENU` off).
const MENU_LABELS: Readonly<Record<MenuItem, string>> = {
  about: "About",
  channels: "Channels",
  settings: "Settings",
  signOut: "Sign out",
  exit: "Exit",
};

interface Layout {
  readonly s: (px: number) => number;
  readonly channelWidth: number;
  readonly gridWidth: number;
  readonly rowHeight: number;
  /** Whether a cell has room for a second line at the viewer's font scale. */
  readonly twoLines: boolean;
}

function layoutFor(width: number, insets: Insets, fontScale: number): Layout {
  const s = scaleFor(width);
  const channelWidth = s(CHANNEL_COLUMN_WIDTH);
  return {
    s,
    channelWidth,
    // The grid keeps to the safe area of the viewer's screen fit at both sides.
    gridWidth: width - insets.left - insets.right - channelWidth,
    rowHeight: s(ROW_HEIGHT),
    twoLines: twoLinesFit(fontScale),
  };
}

// Fire `DWELL_MS`: how long the focus rests on a channel before its holdings are read.
const HOLDINGS_DWELL_MS = 200;

// Fire `KeepOrder`: the identity block stays; the list gives way first, then the hours, On now / Next and the tags.
type BoxSlot = "identity" | "tags" | "onNow" | "hours" | "list";
const BOX_KEEP_ORDER: readonly BoxSlot[] = [
  "identity",
  "tags",
  "onNow",
  "hours",
  "list",
];

// The channel box (reference GuideChannelPanel, #777): the mark beside the number, band flag, name and tag line; then the tags, and what is
// on now and next on the row, then what the channel holds (`held`, #757). Sizes are Fire's dp and sp at two design pixels each. A box too
// short for it all leaves whole lines out (`BOX_KEEP_ORDER`).
function ChannelBox(props: {
  row: GuideRow;
  identity: ChannelIdentity | null;
  /** `playsLine` of a channel with no personality, once its names are read. */
  plays: string | null;
  held: ChannelHoldings | null;
  nowMs: number;
  words: GuideWords;
  initials: string;
  s: (px: number) => number;
  /** The height the box has (see `PanelBody`). */
  room: number | null;
}) {
  const palette = useGuidePalette();
  const colors = SET_LOOK[useGuideTheme().theme];
  const { row, identity, plays, held, nowMs, words, initials, s, room } = props;
  const band = numberBandOf(row.channelNumber);
  const tagLine = identity === null ? null : tagLineOf(identity, plays);
  const tags = identity === null ? [] : channelTagsOf(identity);
  const line = onNowNextLine(row.cells, nowMs, formatClock, words);
  const slots: PanelSlot<BoxSlot>[] = [
    {
      key: "identity",
      node: (
        <View
          testID="channel-identity"
          style={{ flexDirection: "row", alignItems: "center" }}
        >
          <ChannelMark
            markKey={row.markKey}
            initials={initials}
            box={{ width: s(MARK_WIDTH * 2), height: s(MARK_HEIGHT * 2) }}
            fontSize={s(MARK_FONT)}
            color={palette.text}
            tint={colors.markTint}
          />
          <View style={{ flexShrink: 1, marginLeft: s(24) }}>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <Text
                style={{
                  fontSize: s(22),
                  ...guideFigures("400"),
                  color: palette.dim,
                }}
              >
                CHANNEL {row.channelNumber}
              </Text>
              {band !== null && (
                <View style={{ marginLeft: s(20) }}>
                  <BandFlag
                    text={bandFlagText(band)}
                    accent={colors.band[band]}
                    color={colors.textSecondary}
                    s={s}
                  />
                </View>
              )}
            </View>
            <Text
              numberOfLines={1}
              style={{
                fontSize: s(40),
                ...guideText("600"),
                color: palette.text,
              }}
            >
              {row.channelName}
            </Text>
            {tagLine !== null && (
              <Text
                numberOfLines={tagLine.personality ? 2 : 1}
                style={{
                  fontSize: s(26),
                  lineHeight: tagLine.personality ? s(30) : undefined,
                  color: tagLine.personality ? palette.text : palette.dim,
                }}
              >
                {tagLine.text}
              </Text>
            )}
          </View>
        </View>
      ),
    },
  ];
  if (tags.length > 0) {
    slots.push({
      key: "tags",
      // TagRow brings 8 of the 12 (Fire's 6 dp between lines) itself.
      lead: s(4),
      node: (
        <View>
          <TagRow
            tags={tags.map((text) => ({ kind: "plain", text }))}
            s={s}
            color={palette.text}
            quiet={palette.dim}
            stroke={colors.keyCapStroke}
          />
        </View>
      ),
    });
  }
  if (line !== null) {
    // Fire `OnNowRow`: "Next: ..." shows only when the whole line fits, and only then does the title give way. One line
    // high and wrapping, so a Next that does not fit goes whole to a line that is not seen.
    const onNowText = {
      fontSize: s(22),
      lineHeight: s(30),
      color: palette.dim,
    };
    slots.push({
      key: "onNow",
      lead: s(12),
      node: (
        <View
          testID="channel-on-now"
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            height: s(30),
            overflow: "hidden",
          }}
        >
          <View style={{ flexDirection: "row", maxWidth: "100%" }}>
            <Text numberOfLines={1} style={{ flexShrink: 1, ...onNowText }}>
              {line.onNow}
            </Text>
            <Text style={onNowText}>
              {" \u00B7 "}
              {line.minutesLeft}
            </Text>
          </View>
          {line.next !== null && (
            <Text numberOfLines={1} style={onNowText}>
              {" \u00B7 "}
              {line.next}
            </Text>
          )}
        </View>
      ),
    });
  }
  if (held !== null) {
    const drawn = { held, s, primary: palette.text, secondary: palette.dim };
    slots.push({
      key: "hours",
      lead: s(12),
      node: <HoldingsHours {...drawn} />,
    });
    if (held.names.length > 0) {
      slots.push({
        key: "list",
        lead: s(4),
        node: <HoldingsList {...drawn} />,
      });
    }
  }
  return (
    <PanelBody
      slots={slots}
      order={BOX_KEEP_ORDER}
      room={room}
      overview={null}
    />
  );
}

/**
 * The mark of a cell that runs on past one side of the page (Fire `cellLook`): 5 dp deep and 10 dp tall, 1.5 dp
 * stroke, the tip 6 dp in from the viewport's edge, which is `at` in from that side of the card.
 */
function Chevron(props: {
  side: "left" | "right";
  at: number;
  height: number;
  color: string;
  s: (px: number) => number;
}) {
  const { side, at, height, color, s } = props;
  const width = s(34);
  const inset = s(CHEVRON_INSET);
  const tip = side === "left" ? inset : width - inset;
  const tail = side === "left" ? tip + s(10) : tip - s(10);
  const middle = height / 2;
  return (
    <View
      testID={side === "left" ? "guide-cell-earlier" : "guide-cell-later"}
      style={{
        position: "absolute",
        top: 0,
        [side]: at,
      }}
    >
      <Svg width={width} height={height}>
        <Path
          d={`M${tail} ${middle - s(10)}L${tip} ${middle}L${tail} ${middle + s(10)}`}
          stroke={color}
          strokeWidth={s(3)}
          fill="none"
        />
      </Svg>
    </View>
  );
}

function CellView(props: {
  cell: GuideCell;
  focused: boolean;
  /** Reduced motion: the focus fill switches at once (Fire `snap`). */
  still: boolean;
  /** The row was on screen already, so a cell of it that gains the focus fades in; a new row's is just there. */
  rowShown: boolean;
  originMs: number;
  viewportStartMs: number;
  spanMs: number;
  nowMs: number;
  layout: Layout;
  wording: PanelWording;
  /** In a run of short programmes: the run's label writes the title, and the cell only while focused. */
  inRun: boolean;
  /** On the channel live TV is on. */
  playing: boolean;
}) {
  const palette = useGuidePalette();
  const styles = useThemedStyles(stylesFor);
  const { cell, focused, originMs, viewportStartMs, spanMs, layout, wording } =
    props;
  const { nowMs, inRun, still } = props;
  // The focus fill stays up after the focus has gone, until it has faded.
  const [lit, setLit] = useState(focused);
  if (focused && !lit) {
    setLit(true);
  }
  const filled = focused || (lit && !still);
  const unlight = useCallback(() => setLit(false), []);
  const { s, gridWidth, rowHeight } = layout;
  const { left, width, compact } = cellBox(
    Math.max(cell.startMs, originMs),
    cell.endMs,
    viewportStartMs,
    spanMs,
    gridWidth,
    s,
  );
  const label =
    compact || (inRun && !focused)
      ? ""
      : cell.kind === "slate"
        ? // The Fire draws a slate on the grid as the "OFF THE AIR" plate and says when it ends in the panel (`CellLabels.kt`).
          wording.offTheAirWord
          ? wordsOf(wording).offAir.toUpperCase()
          : `Off air until ${formatClock(cell.endMs)}`
        : cell.kind === "break"
          ? STATION_BREAK.toUpperCase()
          : (cell.title ?? wordsOf(wording).removed);
  const second =
    compact || !layout.twoLines
      ? null
      : secondLineOf(
          cell.info,
          timeX(
            cell.endMs,
            Math.max(cell.startMs, originMs),
            spanMs,
            gridWidth,
          ),
          s,
        );
  // A slate and a break are plates.
  const plate = cell.kind === "slate" || cell.kind === "break";
  const height = rowHeight - s(CELL_GAP);
  // A chevron where the cell runs on past the page (Fire `drawsEarlier`, `drawsLater`): not back past the grid's start,
  // and its room is kept when focused, so the title does not move.
  const earlier =
    !compact && viewportStartMs > originMs && cell.startMs < viewportStartMs;
  const later = !compact && cell.endMs > viewportStartMs + spanMs;
  // How far the card runs past the viewport at each side.
  const cutLeft = Math.max(0, -left);
  const cutRight = Math.max(0, left + width - gridWidth);
  const onAir = !plate && cell.startMs <= nowMs && nowMs < cell.endMs;
  // Over the whole card, whatever its padding.
  const corners = {
    position: "absolute",
    left: 0,
    top: 0,
    width,
    height,
    borderRadius: s(CELL_RADIUS),
  } as const;
  // Fire's `drawProgress`: 1.5 dp along the bottom edge, filled to the now line.
  const progress = (testID: string) => (
    <View
      testID={testID}
      style={{
        position: "absolute",
        left: 0,
        bottom: 0,
        width,
        height: s(3),
        backgroundColor: palette.progressTrack,
      }}
    >
      <View
        testID={`${testID}-done`}
        style={{
          height: s(3),
          width: Math.min(
            width,
            Math.max(
              0,
              timeX(nowMs, viewportStartMs, spanMs, gridWidth) - left,
            ),
          ),
          backgroundColor: palette.progress,
        }}
      />
    </View>
  );
  return (
    <View
      // Every cell, titled or not, says Fire's description in place of its drawn text.
      accessible
      accessibilityLabel={cellSpokenLabel(cell, nowMs, props.playing, wording)}
      // Fire's `focusOf` is null under the menu, so nothing is focused or selected there.
      aria-selected={focused}
      style={[
        styles.cell,
        {
          left,
          top: s(CELL_INSET),
          width,
          height,
          borderRadius: s(CELL_RADIUS),
          // 12 dp from the card's edge, or the viewport's where it cuts the card, focused or not (Fire `placeText`).
          // None on a compact cell: it writes nothing, and padding wider than the card would widen it.
          ...(!compact && {
            paddingLeft: cutLeft + s(TEXT_INSET + (earlier ? CHEVRON_ROOM : 0)),
            paddingRight: cutRight + s(later ? CHEVRON_ROOM : TEXT_INSET),
          }),
          // A fill alone, at rest and focused (`FocusFill`, over it), plates too (Fire `drawGuideCard`).
          backgroundColor: palette.cell,
        },
      ]}
    >
      {onAir && (
        // Clipped to the card's corners.
        <View
          testID="guide-cell-progress-clip"
          style={[corners, { overflow: "hidden" }]}
        >
          {progress("guide-cell-progress")}
        </View>
      )}
      {filled && (
        <FocusFill
          focused={focused}
          from={still || !props.rowShown ? 1 : 0}
          onGone={unlight}
          style={{
            ...corners,
            overflow: "hidden",
            backgroundColor: palette.focus,
            // Fire's outline, drawn inside the card.
            borderWidth: s(FOCUS_OUTLINE),
            borderColor: palette.ring,
          }}
        >
          {onAir && progress("guide-cell-focus-progress")}
          {/* Fire's lamp bar, 3 dp in from the card's edge; a card under 24 dp has none. */}
          {width >= s(48) && (
            <View
              testID="guide-cell-lamp"
              style={{
                position: "absolute",
                left: s(6 - FOCUS_OUTLINE),
                top: (height - s(40)) / 2 - s(FOCUS_OUTLINE),
                width: s(6),
                height: s(40),
                borderRadius: s(3),
                backgroundColor: palette.ring,
              }}
            />
          )}
        </FocusFill>
      )}
      <Text
        numberOfLines={1}
        style={{
          fontSize: s(TITLE_FONT),
          lineHeight: s(TITLE_FONT),
          // One weight focused or not, so a move does not lay the title out again.
          ...guideText(plate ? "600" : "500"),
          color: focused
            ? palette.focusText
            : plate
              ? palette.dim
              : palette.text,
        }}
      >
        {label}
      </Text>
      {second !== null && (
        <Text
          numberOfLines={1}
          style={{
            fontSize: s(SECOND_LINE_FONT),
            lineHeight: s(SECOND_LINE_FONT),
            color: focused ? palette.focusDim : palette.dim,
          }}
        >
          {second}
        </Text>
      )}
      {/* Fire draws none while the fill has any opacity. */}
      {!filled && earlier && (
        <Chevron
          side="left"
          at={cutLeft}
          height={height}
          color={palette.dim}
          s={s}
        />
      )}
      {!filled && later && (
        <Chevron
          side="right"
          at={left + width - gridWidth}
          height={height}
          color={palette.dim}
          s={s}
        />
      )}
    </View>
  );
}

export function Guide(props: GuideProps) {
  const palette = useGuidePalette();
  const colors = SET_LOOK[useGuideTheme().theme];
  const styles = useThemedStyles(stylesFor);
  const { days, nextDays, nowMs, describe, onTune, onClose, onMenu, onAbout } =
    props;
  const lockedMenu = props.lockedMenu;
  const likeFire = props.selectLikeFire ?? GUIDE_SELECT_LIKE_FIRE;
  const [note, setNote] = useState(props.firstVisitNote === true);
  const disabled = useRef(props.disabled === true);
  disabled.current = props.disabled === true;
  const { width, fontScale } = useWindowDimensions();
  const insets = useSafeInsets();
  const layout = useMemo(
    () => layoutFor(width, insets, fontScale),
    [width, insets, fontScale],
  );
  // The details panel runs from the safe edge up to the picture's hole with a 24 dp (48 px) gap, as Fire's `GuideGeometry.panelWidth`.
  const hole = pictureRect(width, insets);
  const panelWidth = hole.left - insets.left - layout.s(48);
  const vertical = useMemo(
    () => guideVertical(layout.s, insets),
    [layout.s, insets],
  );
  const { s } = layout;
  const spanMs = DEFAULT_VIEWPORT_SPAN_MS;

  // The window starts at the half hour now is in, and moves on with it (Fire `tick`).
  const origin = floorToSlot(nowMs);
  // Null once it has ended, so the model is rebuilt from the schedule then.
  const held =
    props.held != null && nowMs < props.held.blockEndMs ? props.held : null;
  const model: GuideModel = useMemo(
    () =>
      buildGuideModel({
        days,
        nextDays,
        nowMs,
        startMs: origin,
        hours: props.hours,
        describe,
        held,
      }),
    // `nowMs` is left out: all the model takes from it is the window's start, and `origin` carries that.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [days, nextDays, origin, props.hours, describe, held],
  );
  const catalog = props.catalog ?? StarterCatalog;
  const library = useNamedLibrary(props.library, props.libraries);
  // Every channel's identity, read once per lineup: the box shows it the moment focus reaches the channel.
  const identities = useMemo(() => {
    const out = new Map<string, ChannelIdentity>();
    for (const day of days) {
      const identity = channelIdentityOf(day.channel, catalog);
      if (identity !== null) out.set(day.channel.id.value, identity);
    }
    return out;
  }, [days, catalog]);

  // What the focused channel holds, read once the focus has rested on it on the channel column (Fire `followHoldings`).
  const [shownHeld, setShownHeld] = useState<{
    readonly day: ChannelDay;
    readonly held: ChannelHoldings | null;
  } | null>(null);

  // Initials for the channels with no mark, unique within a band over the whole guide (the reference's assignInitials).
  const initials = useMemo(
    () =>
      assignInitials(
        model.rows.map((r) => ({
          id: r.channelId,
          number: r.channelNumber,
          name: r.channelName,
        })),
      ),
    [model],
  );
  const labelCovered = usePictureLabelCovered();
  const label = useMemo(
    () =>
      pictureLabelOf(
        model,
        props.currentChannel ?? null,
        nowMs,
        props.pictureLead,
      ),
    [model, props.currentChannel, nowMs, props.pictureLead],
  );
  const menuItems = useMemo(
    () =>
      menuItemsOf(
        props.settingsMenu ?? GUIDE_SETTINGS_MENU,
        model.rows.length > 0,
      ),
    [props.settingsMenu, model.rows.length],
  );
  const ctx: GuideNavContext = useMemo(
    () => ({
      menuItems,
      nowMs,
      viewportSpanMs: spanMs,
      visibleRows: VISIBLE_ROWS,
      currentChannel: props.currentChannel ?? null,
      selectLikeFire: likeFire,
      // The time the unlabelled width stands for on the grid: a break shorter than it is passed over.
      narrowBreakBelowMs: (s(COMPACT_BELOW) / layout.gridWidth) * spanMs,
    }),
    [
      nowMs,
      spanMs,
      props.currentChannel,
      likeFire,
      s,
      layout.gridWidth,
      menuItems,
    ],
  );

  const [nav, setNav] = useState<{
    model: GuideModel;
    nowMs: number;
    state: GuideNavState;
  }>(() => ({ model, nowMs, state: initialState(model, ctx) }));
  // A rebuilt model invalidates the indices, and a later now can end the focused programme: both are followed here,
  // and kept, so the next tick starts from what is on screen.
  const current =
    nav.model === model && nav.nowMs === nowMs
      ? nav
      : {
          model,
          nowMs,
          state: rebuiltState(nav.model, nav.state, model, ctx, nav.nowMs),
        };
  if (current !== nav) setNav(current);
  const latest = useRef(current);
  latest.current = current;
  const latestCtx = useRef(ctx);
  latestCtx.current = ctx;

  const wrapHold = useRef(new WrapHold());
  const press = useCallback(
    (key: GuideKey, repeat = false) => {
      if (disabled.current) return;
      const { model: m, state } = latest.current;
      const result = reduce(m, state, key, latestCtx.current);
      // Up and Down on the grid go round the ends of the rows; a held one waits there first.
      if (state.menu === null && (key === "up" || key === "down")) {
        const from = state.focus?.row ?? 0;
        const to = result.state.focus?.row ?? 0;
        const wraps = key === "down" ? to < from : to > from;
        if (!wrapHold.current.allows(wraps, repeat, monotonicMs())) return;
      }
      latest.current = { ...latest.current, state: result.state };
      setNav(latest.current);
      if (result.effect?.type === "tune") {
        onTune(result.effect.channelNumber);
      } else if (result.effect?.type === "close") {
        onClose();
      } else if (result.effect?.type === "menu") {
        const item = result.effect.item;
        if (item === "exit") onClose();
        else if (lockedMenu?.includes(item) !== true) {
          if (item === "about") {
            const row = m.rows[state.focus?.row ?? -1];
            if (row !== undefined) onAbout?.(row.channelId);
          } else onMenu?.(item);
        }
      }
    },
    [onTune, onClose, onMenu, onAbout, lockedMenu],
  );

  const boxDay = current.state.onChannel
    ? days.find(
        (d) =>
          d.channel.id.value ===
          current.model.rows[current.state.focus?.row ?? -1]?.channelId,
      )
    : undefined;
  useEffect(() => {
    // Any move drops what was shown: the next rest reads again.
    setShownHeld(null);
    if (boxDay === undefined) return undefined;
    let live = true;
    const timer = setTimeout(() => {
      // Nothing held, whatever went wrong: the box shows the channel without it.
      holdingsOfDay(boxDay, describe)
        .catch(() => null)
        .then((held) => {
          if (live) setShownHeld({ day: boxDay, held });
        });
    }, HOLDINGS_DWELL_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [boxDay, describe]);

  // A channel with no personality says what it plays instead (Fire `ChannelIdentity.plays`); no rest needed, as the
  // lookups are the day's and the library's own.
  const [shownPlays, setShownPlays] = useState<{
    readonly day: ChannelDay;
    readonly line: string | null;
  } | null>(null);
  useEffect(() => {
    if (boxDay === undefined) return undefined;
    // Nothing is looked up for a channel that has its line already (Fire skips them too).
    const identity = identities.get(boxDay.channel.id.value);
    if (identity === undefined || tagLineOf(identity) !== null)
      return undefined;
    let live = true;
    channelPropertiesOf(
      boxDay.channel,
      catalog,
      sheetWords(boxDay, describe, library),
    ).then(
      (properties) => {
        if (live) {
          setShownPlays({ day: boxDay, line: playsLine(properties) });
        }
      },
      // The box shows the channel without the line.
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [boxDay, catalog, describe, library, identities]);

  // The next day is wanted once the guide's window (Fire's 6 h, from now or the viewport start, whichever is later) reaches
  // today's day end, whatever the focus or keys, and asked for once (#292).
  const askedNextDay = useRef(false);
  const viewportStartMs = current.state.viewportStartMs;
  const { dayEndMs, onNeedNextDay } = props;
  const windowMs =
    Math.max(props.hours ?? DEFAULT_HOURS, DEFAULT_HOURS) * HOUR_MS;
  useEffect(() => {
    if (askedNextDay.current || dayEndMs === undefined) return;
    if (Math.max(nowMs, viewportStartMs) + windowMs >= dayEndMs) {
      askedNextDay.current = true;
      onNeedNextDay?.();
    }
  }, [viewportStartMs, nowMs, windowMs, dayEndMs, onNeedNextDay]);

  // Debug builds only: the guide mounted, and its root was laid out (drawn) once: a stick run can then tell a guide that
  // was asked for but never drawn from one that was drawn and not captured.
  useEffect(() => {
    trace("guide:open", "mounted");
    // Debug builds only: whole minutes from now to the end of today's day, what the viewport must reach to ask for the next one.
    if (dayEndMs !== undefined) {
      trace("guide:dayend", undefined, Math.round((dayEndMs - nowMs) / 60000));
    }
    // Once, at mount: the later values are not this trace's business.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const laidOut = useRef(false);
  const onRootLayout = useCallback(() => {
    if (laidOut.current) return;
    laidOut.current = true;
    trace("guide:shown", "layout");
  }, []);

  // D-pad and Select from the remote. Only a press counts, not the release (eventKeyAction 1).
  const okRepeat = useOkRepeat();
  // One each, so Up then Down is never taken for one held key.
  const upRepeat = useOkRepeat();
  const downRepeat = useOkRepeat();
  // Menu opens or closes the menu once a press (Fire `guideKey`): held, it would flap the sheet.
  const menuRepeat = useOkRepeat();
  useTVEventHandler(
    unlessOpening((event) => {
      // Debug builds only (the literal `__DEV__`, so a release bundle folds this away): a key the guide gives no meaning asks for the
      // next day on demand, through the same `onNeedNextDay` the viewport crossing calls and at most once with it, so the real
      // build and its traces run (#287). The colour key "red" never reached the stick's handler (run 5); these are names the Vega
      // docs list for useTVEventHandler: `info` and `page_down` from the Fire TV remote's set, `num_5` from a universal remote.
      // A press that is ignored says which guard held.
      if (
        __DEV__ &&
        ["info", "page_down", "num_5"].includes(event.eventType) &&
        event.eventKeyAction !== 1
      ) {
        if (disabled.current) {
          // Under an overlay (the sign-out question, the Settings sheet and the PIN pad over it) this key is not the guide's, and says nothing: a
          // `num_5` here may be a digit of a PIN, and no PIN ever reaches a trace.
          return;
        } else if (askedNextDay.current) {
          trace("guide:nextday", "ignored-asked");
        } else if (onNeedNextDay === undefined) {
          trace("guide:nextday", "ignored-unwired");
        } else {
          askedNextDay.current = true;
          trace("guide:nextday", "forced");
          onNeedNextDay();
        }
        return;
      }
      const key = keyOf(event.eventType);
      const released = event.eventKeyAction === 1;
      const okHeld = okRepeat(key === "select", released);
      const menuHeld = menuRepeat(key === "menu", released);
      const heldUp = upRepeat(key === "up", released);
      const heldDown = downRepeat(key === "down", released);
      if (released) return;
      if (key !== null && key !== "back" && !okHeld && !menuHeld) {
        setNote(false);
        press(key, heldUp || heldDown);
      }
    }),
  );
  // Back goes through the platform's back handler, which this consumes so the app does not exit under the guide.
  useEffect(() => {
    const sub = addBackListener(() => {
      // A question over the guide takes Back itself: not consumed here, so it reaches that handler.
      if (disabled.current) return false;
      setNote(false);
      press("back");
      return true;
    });
    return () => sub.remove();
  }, [press]);

  const { state } = current;
  // What Back will do, said on the hint line (`GUIDE_BACK_LABEL`). The `disabled` overlay (the sign-out question) is not folded
  // in: the guide takes no keys then, and the hint is behind the overlay.
  const backLabels = props.backLabel ?? GUIDE_BACK_LABEL;
  const backLabel: BackLabel = backLabels
    ? backLabelOf(model, state, ctx)
    : "Close";
  // The panel's time wording and the slate and removed words, one source for the panel, the grid and the channel box.
  const wording = useMemo(
    () => ({ ...GUIDE_PANEL_WORDING, ...props.panelWording }),
    [props.panelWording],
  );
  const words = wordsOf(wording);
  // Family Mode, as the caller says it: About is one of the menu rows it switches off.
  const familyMode = lockedMenu?.includes("about") === true;
  const focus = state.focus;
  const focusedRow = focus === null ? undefined : model.rows[focus.row];
  const focusedCell = focusedRow?.cells[focus?.cellIndex ?? -1];
  const item = useItemDetails(
    focusedCell?.kind === "programme" ? focusedCell.itemId : null,
    props.loadDetails,
  );
  const logo = useLogo(item?.logo ?? null, props.logos);
  const tags = useMemo(() => (item === null ? [] : panelTagsOf(item)), [item]);
  // The height the panel's lines have (Fire `PanelColumn`'s `maxHeight`): the top row ends where the grid starts, less the panel's own padding,
  // its border when the properties are open, and the hint row under the lines. Null until both are laid out.
  const [gridY, setGridY] = useState<number | null>(null);
  const [hintHeight, setHintHeight] = useState<number | null>(null);
  const bodyRoom =
    gridY === null || hintHeight === null
      ? null
      : Math.max(
          0,
          gridY -
            insets.top -
            vertical.detailsBottom -
            2 * s(24) -
            (state.infoOpen ? 2 * s(6) : 0) -
            s(12) -
            hintHeight,
        );
  const details =
    focusedRow !== undefined && focusedCell !== undefined
      ? detailsOf(
          focusedRow,
          focusedCell,
          nowMs,
          (props.playingMarker ?? GUIDE_PLAYING_MARKER) &&
            props.currentChannel === focusedRow.channelNumber,
          wording,
          item,
        )
      : null;
  // The focused programme's details, when the panel draws them (not the first-visit note or the channel's box).
  const programme =
    note || (state.onChannel && focusedRow !== undefined) ? null : details;

  const rows = model.rows.slice(state.firstRow, state.firstRow + VISIBLE_ROWS);
  const gridView = {
    originMs: model.startMs,
    spanMs,
    gridWidth: layout.gridWidth,
    s,
  };
  const runs = useRowRuns(rows, gridView, layout.twoLines, fontScale);
  const still = useReducedMotion();
  // The rows of the last frame drawn: Fire composes a row's cells together, so only a new row's cells start filled.
  const shownRows = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => {
    shownRows.current = new Set(rows.map((row) => row.channelId));
  });
  // Cards run on past the time columns to the screen's right edge (Fire's `bleed`).
  const bledMs = (insets.right / layout.gridWidth) * spanMs;
  const ticks: number[] = [];
  for (
    let t = state.viewportStartMs;
    t < state.viewportStartMs + spanMs;
    t += SLOT_MS
  ) {
    ticks.push(t);
  }
  const xOf = (ms: number) =>
    timeX(ms, state.viewportStartMs, spanMs, layout.gridWidth);
  const nowX = xOf(nowMs);
  const nowVisible = nowX >= 0 && nowX < layout.gridWidth;

  // The hint row at the panel's foot; its height is part of what the panel's lines are fitted around.
  const hintRow = (pairs: readonly KeyHintPair[]) => (
    <View
      testID="panel-hint"
      style={{ marginTop: s(12), flexShrink: 0 }}
      onLayout={(e) => setHintHeight(e.nativeEvent.layout.height)}
    >
      <GuideColorsOverride colors={colors}>
        <KeyHintRow fit pairs={pairs} />
      </GuideColorsOverride>
    </View>
  );

  return (
    <View style={styles.fill} accessible={false} onLayout={onRootLayout}>
      {/* The menu is a sheet on the left edge, over the guide dimmed (Fire: GuideMenu.kt, `LeftSheet`): its entries one under another, Up and
          Down between them, the Back hint at its foot. It is drawn last (below), so it is over the grid. */}
      <View
        style={[
          styles.top,
          {
            paddingLeft: insets.left,
            paddingRight: insets.right,
            paddingTop: insets.top,
            paddingBottom: vertical.detailsBottom,
          },
        ]}
      >
        <View
          style={[
            styles.details,
            {
              width: panelWidth,
              // 24 above and below, not 32: the longest content (a two-line film, or an episode with its extra line) has to fit the
              // stack's room on a Safe screen, and the device check showed the last meta line cut by about half a line.
              paddingHorizontal: s(32),
              paddingVertical: s(24),
              borderRadius: s(12),
              borderWidth: state.infoOpen ? s(6) : 0,
              borderColor: palette.ring,
            },
          ]}
        >
          {/* Always here, so what comes into it is read out. A programme's lines stay outside: `SpokenFocus` below says those. */}
          <View style={styles.detailsVoice} aria-live="polite">
            {note ? (
              <View style={styles.detailsBody}>
                <Text
                  numberOfLines={1}
                  style={{
                    fontSize: s(56),
                    ...guideText("800"),
                    color: palette.text,
                  }}
                >
                  {FIRST_VISIT_TITLE}
                </Text>
                <Text style={{ fontSize: s(36), color: palette.text }}>
                  {FIRST_VISIT_BODY}
                </Text>
              </View>
            ) : state.onChannel && focusedRow !== undefined ? (
              <>
                <View style={styles.detailsBody}>
                  <ChannelBox
                    row={focusedRow}
                    identity={identities.get(focusedRow.channelId) ?? null}
                    plays={
                      shownPlays !== null && shownPlays.day === boxDay
                        ? shownPlays.line
                        : null
                    }
                    held={
                      shownHeld !== null && shownHeld.day === boxDay
                        ? shownHeld.held
                        : null
                    }
                    nowMs={nowMs}
                    words={words}
                    initials={initials.get(focusedRow.channelId) ?? ""}
                    s={s}
                    room={bodyRoom}
                  />
                </View>
                {hintRow(channelHint(backLabel, familyMode))}
              </>
            ) : details === null ? (
              <Text style={{ fontSize: s(44), color: palette.text }}>
                {/* The Fire's guide_empty text for a guide with no channel at all. */}
                {model.rows.length === 0
                  ? "Nothing on the guide yet"
                  : "Nothing is scheduled"}
              </Text>
            ) : null}
          </View>
          {programme !== null ? (
            <>
              {/* What yields when the panel is short (Fire's GuidePanel: the title is one line, and the lines below it are dropped from the
                  bottom): this body shrinks and clips, and the hint line under it never does. The overview takes what is left of it, in whole lines. */}
              <View style={styles.detailsBody}>
                <PanelBody
                  room={bodyRoom}
                  slots={[
                    {
                      key: "channel",
                      node: (
                        <ChannelLine
                          line={programme.channel}
                          number={focusedRow?.channelNumber ?? null}
                          colors={colors}
                          s={s}
                        />
                      ),
                    },
                    {
                      key: "title",
                      lead: s(PANEL_LINE_GAP),
                      node: (
                        <PanelTitle
                          key={
                            focusedCell?.kind === "programme"
                              ? focusedCell.itemId
                              : "none"
                          }
                          title={programme.title}
                          logo={logo}
                          plated={colors.markTint !== null}
                          s={s}
                          color={palette.text}
                          fontSize={s(48)}
                        />
                      ),
                    },
                    ...(programme.episode === null
                      ? []
                      : [
                          {
                            key: "episode" as const,
                            lead: s(PANEL_LINE_GAP),
                            node: (
                              <Text
                                numberOfLines={1}
                                style={{ fontSize: s(22), color: palette.dim }}
                              >
                                {programme.episode}
                              </Text>
                            ),
                          },
                        ]),
                    ...(programme.meta === null && !programme.onAir
                      ? []
                      : [
                          {
                            key: "meta" as const,
                            lead: s(PANEL_LINE_GAP),
                            node: (
                              <MetaRow
                                now={programme.onAir}
                                nowWord={NOW}
                                meta={programme.meta}
                                s={s}
                                accent={colors.nowLine}
                                color={palette.dim}
                              />
                            ),
                          },
                        ]),
                    ...(item === null || tags.length === 0
                      ? []
                      : [
                          {
                            key: "tags" as const,
                            node: (
                              <TagRow
                                tags={tags}
                                s={s}
                                color={palette.text}
                                quiet={palette.dim}
                                stroke={colors.keyCapStroke}
                              />
                            ),
                          },
                        ]),
                    ...(programme.onAir && focusedCell?.kind === "programme"
                      ? [
                          {
                            key: "progress" as const,
                            lead: s(PANEL_LINE_GAP),
                            node: (
                              <ProgressLine
                                startMs={focusedCell.startMs}
                                endMs={focusedCell.endMs}
                                nowMs={nowMs}
                                height={s(4)}
                                track={colors.line}
                                fill={colors.nowLine}
                              />
                            ),
                          },
                        ]
                      : []),
                    {
                      key: "time",
                      lead: s(PANEL_LINE_GAP),
                      node: (
                        <TimeRow
                          details={programme}
                          cell={focusedCell}
                          nowMs={nowMs}
                          s={s}
                          color={palette.dim}
                          strong={palette.text}
                        />
                      ),
                    },
                  ]}
                  overview={
                    programme.overview === null
                      ? null
                      : (left) => (
                          <Overview
                            key={programme.overview}
                            text={programme.overview ?? ""}
                            room={left}
                            fontSize={s(22)}
                            lineHeight={s(30)}
                            color={palette.dim}
                          />
                        )
                  }
                />
              </View>
              {hintRow(
                (backLabels && state.menu !== null) ||
                  state.infoOpen ||
                  focusedCell === undefined
                  ? [
                      backHint(backLabel),
                      ...(state.menu === null ? menuHint(backLabel) : []),
                    ]
                  : selectHint(
                      focusedCell,
                      nowMs,
                      likeFire,
                      backLabel,
                      !familyMode && leftGoesToChannel(model, state, ctx),
                    ),
              )}
            </>
          ) : null}
          <SpokenFocus
            words={programme === null ? "" : spokenDetails(programme)}
          />
        </View>
      </View>

      <View
        testID="guide-grid"
        onLayout={(e) => setGridY(e.nativeEvent.layout.y)}
        style={[
          styles.grid,
          {
            paddingLeft: insets.left,
            paddingRight: insets.right,
            paddingTop: vertical.gridTop,
            paddingBottom: vertical.gridBottom,
          },
        ]}
      >
        {/* Fire's `ClockStrip` (ui/GuideGrid.kt): 20 dp, a tick and its time each half hour, a 1 dp rule along the foot. */}
        <View testID="guide-clock" style={[styles.header, { height: s(40) }]}>
          <View style={[styles.clockBox, { width: layout.channelWidth }]}>
            {(props.showClock ?? GUIDE_CLOCK) && (
              <Text
                numberOfLines={1}
                style={[styles.clock, { fontSize: s(22) }]}
              >
                {dayTimeText(nowMs)}
              </Text>
            )}
          </View>
          <View testID="guide-ticks" style={{ width: layout.gridWidth }}>
            {ticks.map((t, i) => (
              <React.Fragment key={t}>
                <View
                  testID="guide-tick"
                  style={[
                    styles.tickMark,
                    {
                      left: xOf(t),
                      bottom: s(2),
                      width: s(2),
                      height: s(12),
                    },
                  ]}
                />
                <Text
                  numberOfLines={1}
                  style={[
                    styles.tick,
                    {
                      left: xOf(t) + s(12),
                      fontSize: s(22),
                      lineHeight: s(40),
                    },
                  ]}
                >
                  {tickText(t, ticks[i - 1] ?? nowMs)}
                </Text>
              </React.Fragment>
            ))}
          </View>
          {/* On to both edges of the screen, past the safe area the labels keep to. */}
          <View
            testID="guide-rule"
            style={[
              styles.rule,
              { left: -insets.left, right: -insets.right, height: s(2) },
            ]}
          />
        </View>
        <View>
          {rows.map((row, i) => {
            const rowIndex = state.firstRow + i;
            // Nothing of the grid is focused under the menu (Fire `focusOf`, `channelFocusOf`).
            const focusedRowHere =
              state.menu === null && focus?.row === rowIndex;
            const channelFocused = focusedRowHere && state.onChannel;
            // A programme holds the focus: on the column only the outline says so (Fire `focusOf`).
            const rowFocused = focusedRowHere && !state.onChannel;
            const focusedIndex = rowFocused ? focus?.cellIndex : undefined;
            return (
              <View
                key={row.channelId}
                style={[styles.row, { height: layout.rowHeight }]}
              >
                <ChannelTile
                  number={row.channelNumber}
                  name={row.channelName}
                  markKey={row.markKey}
                  initials={initials.get(row.channelId) ?? ""}
                  stripe={stripeBandOf(row.channelNumber)}
                  // Fire's `dividerBandAt`: between two visible rows of different bands.
                  divider={
                    i > 0 &&
                    numberBandOf(rows[i - 1].channelNumber) !==
                      numberBandOf(row.channelNumber)
                      ? numberBandOf(row.channelNumber)
                      : null
                  }
                  playing={row.channelNumber === props.currentChannel}
                  rowFocused={rowFocused}
                  focused={channelFocused}
                  height={layout.rowHeight - s(CELL_GAP)}
                  colors={colors}
                  s={s}
                />
                <View
                  style={{
                    width: layout.gridWidth + insets.right,
                    height: layout.rowHeight,
                    overflow: "hidden",
                  }}
                >
                  {row.cells
                    .map((cell, cellIndex) => ({ cell, cellIndex }))
                    .filter(
                      ({ cell }) =>
                        cell.endMs > state.viewportStartMs &&
                        cell.startMs < state.viewportStartMs + spanMs + bledMs,
                    )
                    .map(({ cell, cellIndex }) => (
                      <CellView
                        key={cell.startMs}
                        cell={cell}
                        focused={cellIndex === focusedIndex}
                        still={still}
                        rowShown={shownRows.current.has(row.channelId)}
                        originMs={model.startMs}
                        viewportStartMs={state.viewportStartMs}
                        spanMs={spanMs}
                        nowMs={nowMs}
                        layout={layout}
                        wording={wording}
                        playing={row.channelNumber === props.currentChannel}
                        inRun={runs.rows[i].some(
                          ({ run }) =>
                            cellIndex >= run.first && cellIndex <= run.last,
                        )}
                      />
                    ))}
                  {runs.rows[i].map(({ run, need }) => (
                    <RunLabel
                      key={`run-${run.startMs}`}
                      run={run}
                      need={need}
                      cells={row.cells}
                      focusedIndex={focusedIndex ?? null}
                      view={{
                        ...gridView,
                        viewportStartMs: state.viewportStartMs,
                      }}
                      height={layout.rowHeight - s(CELL_GAP)}
                    />
                  ))}
                </View>
              </View>
            );
          })}
          {nowVisible && (
            // Fire's `NowLine`: a 6 dp triangle on the strip's rule (so it starts that far above the rows) over a 1 dp rail.
            <View
              testID="guide-now"
              pointerEvents="none"
              style={[
                styles.now,
                {
                  left: layout.channelWidth + nowX - s(6),
                  top: -s(12),
                  width: s(12),
                },
              ]}
            >
              <Svg width={s(12)} height={s(12)}>
                <Path
                  d={`M0 0H${s(12)}L${s(6)} ${s(12)}Z`}
                  fill={colors.nowLine}
                />
              </Svg>
              <View
                testID="guide-now-rail"
                style={[
                  styles.now,
                  {
                    top: s(12),
                    left: s(5),
                    width: s(2),
                    backgroundColor: palette.now,
                  },
                ]}
              />
            </View>
          )}
        </View>
      </View>
      {runs.measurer}
      {label !== null && !labelCovered && (
        // The label along the top of the picture (Fire `PictureLabelBar`): 32 dp tall, always the Dark tokens, as it sits over video. The scrim is
        // the page colour at 88% for the top 24 dp, fading to nothing over the last 8 dp so no hard edge crosses the picture.
        <View
          pointerEvents="none"
          accessible
          accessibilityLabel={`${label.number} ${
            label.lead === null
              ? label.channelName
              : `${label.lead}: ${label.title}`
          }`}
          style={{
            position: "absolute",
            left: hole.left,
            top: hole.top,
            width: hole.width,
          }}
        >
          <View
            style={{
              height: s(64),
              flexDirection: "row",
              alignItems: "center",
              paddingHorizontal: s(20),
            }}
          >
            <Svg
              style={StyleSheet.absoluteFill}
              width={hole.width}
              height={s(64)}
            >
              <Defs>
                <LinearGradient
                  id="picture-label-scrim"
                  x1={0}
                  y1={0}
                  x2={0}
                  y2={1}
                >
                  {[
                    [0, 0.88],
                    [0.75, 0.88],
                    [1, 0],
                  ].map(([offset, opacity]) => (
                    <Stop
                      key={offset}
                      offset={offset}
                      stopColor={GUIDE_COLORS.dark.page}
                      stopOpacity={opacity}
                    />
                  ))}
                </LinearGradient>
              </Defs>
              <Rect
                width={hole.width}
                height={s(64)}
                fill="url(#picture-label-scrim)"
              />
            </Svg>
            <ChannelMark
              markKey={label.markKey}
              initials={initials.get(label.channelId) ?? ""}
              box={{ width: s(72), height: s(40) }}
              fontSize={s(20)}
              color={GUIDE_COLORS.dark.textPrimary}
              tint={null}
            />
            <Text
              style={{
                marginLeft: s(20),
                marginRight: s(20),
                fontSize: s(22),
                color: GUIDE_COLORS.dark.textPrimary,
                ...guideFigures("600"),
              }}
            >
              {String(label.number).padStart(2, "0")}
            </Text>
            <Text
              numberOfLines={1}
              style={{
                flex: 1,
                fontSize: s(22),
                color: GUIDE_COLORS.dark.textSecondary,
                ...guideText("400"),
              }}
            >
              {label.lead !== null && label.title !== null ? (
                <>
                  {label.lead}:{" "}
                  <Text
                    style={{
                      color: GUIDE_COLORS.dark.textPrimary,
                      ...guideText("600"),
                    }}
                  >
                    {label.title}
                  </Text>
                </>
              ) : (
                <Text
                  style={{
                    color: GUIDE_COLORS.dark.textPrimary,
                    ...guideText("600"),
                  }}
                >
                  {label.channelName}
                </Text>
              )}
            </Text>
          </View>
        </View>
      )}
      {state.menu !== null && (
        <View
          style={styles.menuScrim}
          pointerEvents="none"
          accessible={false}
          importantForAccessibility="no-hide-descendants"
        >
          <View
            style={[
              styles.menuSheet,
              sheetEdgeLine(s, colors, "Right"),
              {
                width: insets.left + s(344),
                paddingLeft: insets.left,
                paddingTop: insets.top,
                paddingBottom: insets.bottom,
                paddingRight: s(16),
              },
            ]}
          >
            {menuItems.map((item, index) => {
              const focused = state.menu === index;
              return (
                <Text
                  key={item}
                  numberOfLines={1}
                  style={[
                    styles.menuText,
                    {
                      height: s(72),
                      marginBottom: s(8),
                      // Fire `panelFocus`: a 3 dp ring and no fill. The padding and the line are less the ring,
                      // which React Native lays out and Compose draws over.
                      borderWidth: s(6),
                      borderColor: focused ? palette.ring : "transparent",
                      borderRadius: s(8),
                      paddingHorizontal: s(14),
                      textAlignVertical: "center",
                      lineHeight: s(60),
                      fontSize: s(26),
                      color: palette.text,
                      // A row Family Mode switched off is dimmer, focused or not.
                      opacity:
                        lockedMenu?.includes(item) === true ? INERT_ALPHA : 1,
                    },
                  ]}
                >
                  {item === "about" && focusedRow !== undefined
                    ? `About ${focusedRow.channelName}`
                    : MENU_LABELS[item]}
                </Text>
              );
            })}
            {/* Under the rows, while the focus is on a locked one (Fire `GuideMenuSheet`): 14 sp. */}
            {state.menu !== null &&
              lockedMenu?.includes(menuItems[state.menu]) === true && (
                <Text
                  numberOfLines={2}
                  style={{
                    paddingLeft: s(20),
                    paddingTop: s(16),
                    ...guideProse(s(28)),
                    color: palette.dim,
                  }}
                >
                  {LOCKED_NOTE}
                </Text>
              )}
            <View style={{ flex: 1 }} />
            <View style={{ paddingHorizontal: s(20) }}>
              <KeyHintRow pairs={[backHint(backLabel)]} />
            </View>
          </View>
        </View>
      )}
    </View>
  );
}

const stylesFor = (c: GuideColors) => {
  const palette = paletteFor(c);
  return StyleSheet.create({
    fill: { ...StyleSheet.absoluteFillObject, justifyContent: "space-between" },
    // The details row may shrink (and clip its last pixels) rather than push the grid off the screen if a long title and a Safe margin leave too little room.
    top: { flexDirection: "row", flexShrink: 1, overflow: "hidden" },
    details: { backgroundColor: palette.panel },
    detailsBody: { flexShrink: 1, overflow: "hidden" },
    detailsVoice: { flexShrink: 1 },
    // The hint under the body never shrinks.
    grid: { backgroundColor: palette.scrim },
    header: { flexDirection: "row" },
    // A scrim of black at 55% over the guide (Fire `SHEET_SCRIM_ALPHA`), and the sheet on its left edge with the 1 dp line facing the screen.
    menuScrim: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: SHEET_SCRIM,
    },
    menuSheet: {
      position: "absolute",
      left: 0,
      top: 0,
      bottom: 0,
      backgroundColor: c.sheet,
    },
    menuText: { ...guideText("500") },
    clockBox: { justifyContent: "center" },
    clock: { color: palette.dim, ...guideFigures("500") },
    tick: {
      position: "absolute",
      top: 0,
      color: palette.dim,
      ...guideFigures("400"),
    },
    tickMark: { position: "absolute", backgroundColor: palette.line },
    rule: { position: "absolute", bottom: 0, backgroundColor: palette.line },
    row: { flexDirection: "row", alignItems: "center" },
    cell: {
      position: "absolute",
      justifyContent: "center",
    },
    now: { position: "absolute", bottom: 0 },
  });
};
