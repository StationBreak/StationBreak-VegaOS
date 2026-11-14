// Reads what an fMP4 init segment says it holds, so the media source's buffer is opened with the codecs the server really
// sent and not the ones a playlist (or a guess) names: the server's master playlist was measured naming a different H.264
// profile than the stream it served (docs: the 12.4 measurement, `avc1.424029` named, High 4.1 sent).
//
// Pure and bounds-checked: the bytes are the server's, so every length is checked against the buffer before it is used,
// and anything unexpected throws `InitSegmentError`, whose text is fixed. Nothing here logs.

export class InitSegmentError extends Error {
  constructor() {
    super("The stream's header could not be read.");
    this.name = "InitSegmentError";
  }
}

export interface InitSegmentTracks {
  /** The video codec as a MIME `codecs` entry, e.g. `avc1.640029`, from the `avcC` box. */
  readonly videoCodec: string;
  /** Whether the segment has an audio track (an `mp4a` sample entry). */
  readonly hasAudio: boolean;
}

/** Container boxes this reader descends into, on the path to a sample description. */
const CONTAINERS: ReadonlySet<string> = new Set([
  "moov",
  "trak",
  "mdia",
  "minf",
  "stbl",
]);

/** The deepest nesting followed (moov/trak/mdia/minf/stbl is 5). */
const MAX_DEPTH = 8;
/** The most boxes listed in one segment, over all walks: an init segment is a few dozen. */
const MAX_BOXES = 2000;

interface Box {
  readonly type: string;
  readonly start: number;
  readonly payload: number;
  readonly end: number;
}

function fourcc(view: DataView, at: number): string {
  return String.fromCharCode(
    view.getUint8(at),
    view.getUint8(at + 1),
    view.getUint8(at + 2),
    view.getUint8(at + 3),
  );
}

/** How many more boxes may be listed in one segment, shared by every walk over it. */
interface Budget {
  left: number;
}

/**
 * The boxes laid end to end in `[from, to)`. Throws on a box that does not fit, and when the shared budget is spent:
 * it is taken BEFORE each box is listed, so a segment of millions of tiny boxes costs at most MAX_BOXES.
 */
function boxesIn(
  view: DataView,
  from: number,
  to: number,
  budget: Budget,
): Box[] {
  const out: Box[] = [];
  let at = from;
  while (at < to) {
    if (--budget.left < 0) throw new InitSegmentError();
    if (to - at < 8) throw new InitSegmentError();
    let size = view.getUint32(at);
    const type = fourcc(view, at + 4);
    let header = 8;
    if (size === 1) {
      if (to - at < 16 || view.getUint32(at + 8) !== 0) {
        throw new InitSegmentError();
      }
      size = view.getUint32(at + 12);
      header = 16;
    } else if (size === 0) {
      size = to - at;
    }
    if (size < header || size > to - at) throw new InitSegmentError();
    out.push({ type, start: at, payload: at + header, end: at + size });
    at += size;
  }
  return out;
}

/** Bytes before the child boxes of a sample entry, after its own 8-byte header. */
const VISUAL_ENTRY_FIELDS = 78;
const AUDIO_ENTRY_FIELDS = 28;

/**
 * The codecs of an init segment. Needs a video track whose sample entry is H.264 (`avc1` or `avc3`) with an `avcC`;
 * the audio track, if any, is only noted (the server transcodes AAC-LC, so `mp4a.40.2`). Throws `InitSegmentError` for
 * anything else, a malformed segment included.
 */
export function readInitSegment(data: ArrayBuffer): InitSegmentTracks {
  const view = new DataView(data);
  let videoCodec: string | null = null;
  let hasAudio = false;
  const budget: Budget = { left: MAX_BOXES };

  const walk = (from: number, to: number, depth: number): void => {
    if (depth > MAX_DEPTH) throw new InitSegmentError();
    for (const box of boxesIn(view, from, to, budget)) {
      if (CONTAINERS.has(box.type)) {
        walk(box.payload, box.end, depth + 1);
      } else if (box.type === "stsd") {
        // Version and flags (4), then the entry count (4), then the sample entries as boxes.
        if (box.end - box.payload < 8) throw new InitSegmentError();
        for (const entry of boxesIn(view, box.payload + 8, box.end, budget)) {
          if (entry.type === "avc1" || entry.type === "avc3") {
            if (videoCodec !== null) continue;
            const inner = entry.payload + VISUAL_ENTRY_FIELDS;
            if (inner > entry.end) throw new InitSegmentError();
            const avcC = boxesIn(view, inner, entry.end, budget).find(
              (child) => child.type === "avcC",
            );
            // configurationVersion, then profile, compatibility and level: the three bytes the codec string spells.
            if (avcC === undefined || avcC.end - avcC.payload < 4) {
              throw new InitSegmentError();
            }
            const hex = (offset: number): string =>
              view
                .getUint8(avcC.payload + offset)
                .toString(16)
                .padStart(2, "0");
            videoCodec = `${entry.type}.${hex(1)}${hex(2)}${hex(3)}`;
          } else if (entry.type === "mp4a") {
            if (entry.payload + AUDIO_ENTRY_FIELDS > entry.end) {
              throw new InitSegmentError();
            }
            hasAudio = true;
          }
        }
      }
    }
  };

  try {
    walk(0, data.byteLength, 0);
  } catch {
    throw new InitSegmentError();
  }
  if (videoCodec === null) throw new InitSegmentError();
  return { videoCodec, hasAudio };
}

/** The AAC-LC codec string the server's audio carries (its master playlist names the same). */
const AUDIO_CODEC = "mp4a.40.2";

/** What the media source's buffer is opened with, for the tracks `data` holds. */
export function sourceBufferChoiceFor(data: ArrayBuffer): {
  readonly type: string;
  readonly hasAudio: boolean;
} {
  const { videoCodec, hasAudio } = readInitSegment(data);
  return {
    type: `video/mp4; codecs="${hasAudio ? `${videoCodec},${AUDIO_CODEC}` : videoCodec}"`,
    hasAudio,
  };
}
