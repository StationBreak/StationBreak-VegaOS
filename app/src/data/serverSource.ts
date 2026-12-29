import {
  failure,
  itemId,
  ok,
  MAX_PAGE_SIZE,
  type MediaServer,
  type ServerResult,
  type Session,
} from "@stationbreak/core";
import { TOO_LARGE_CAUSE } from "@stationbreak/jellyfin";
import type {
  CollectionInfo,
  CollectionMember,
  MediaItem,
  SeriesInfo,
} from "@stationbreak/core";
import type {
  LineupResult,
  LineupSource,
  LoadArgs,
  LoadProgress,
} from "./lineupSource";
import type { ViewerChoices } from "../channels/viewerChoices";
import type { CanonicalId } from "@stationbreak/core";
import type { Lineup } from "@stationbreak/core";
import type { RefreshMeta } from "@stationbreak/core";
import type { LineupStart } from "../lineup/lineupKeeper";
import type { SnapshotRead } from "../lineup/snapshotKeeper";
import type { RepairKeeper } from "../lineup/repairKeeper";
import type { StoredSnapshot } from "./snapshotFile";
import { MAX_CHOSEN_LIBRARIES } from "../limits";
import {
  chosenLibraries,
  type LibrarySelection,
} from "../libraries/librarySelection";
import { mapBounded } from "./mapBounded";
import { stopsSync } from "../libraries/updateLine";
import { decodeRepairs, repairedRun } from "./removedLibraries";
import { backgroundYield } from "./yieldNow";
import {
  nextBoundary,
  planAndBuildAsync,
  planFromStoredDays,
  type LineupPort,
} from "./plan";
import { LineupEdits, rolled } from "@stationbreak/core";
import type { LineupKeeper } from "../lineup/lineupKeeper";
import {
  loadDays,
  saveDays,
  type DayContext,
  type StoredDays,
} from "./storedDays";
import type { ChannelDay } from "@stationbreak/core";
import { KEEP as KEEP_SETS } from "@stationbreak/core";
import { errorClass, trace } from "../debugTrace";
import {
  isStepsCancelled,
  type StepOptions,
  type YieldNow,
} from "@stationbreak/core";
import {
  buildSnapshot,
  plannerId,
  type BuiltSnapshot,
  type CollectionContent,
  type LibraryContent,
} from "./snapshotBuilder";

// The server path: pages the signed-in user's libraries through `MediaServer`, builds the `RuleSnapshot`, plans the
// lineup and builds today's channel days. Storage is reached only through what the caller hands in (the choices reader and
// the stored lineups), and nothing but counts leaves this file in a progress callback or an error.

/**
 * The stored lineup, as lineup/lineupKeeper.ts gives it (handed in so this file names no storage API, noStorage.test.ts):
 * `start` says where a plan starts from and whether its result may be saved, `save` stores one.
 */
export interface StoredLineups {
  start(server: string, user: string, pause?: YieldNow): Promise<LineupStart>;
  save(
    server: string,
    user: string,
    lineup: Lineup,
    meta: RefreshMeta,
    pause?: YieldNow,
    since?: number,
  ): Promise<boolean | "changed">;
  changedSince(server: string, user: string, revision: number): boolean;
  edit: LineupKeeper["edit"];
}

/** The kept library snapshot (lineup/snapshotKeeper.ts), handed in so this file names no storage API (noStorage.test.ts). */
export interface StoredSnapshots {
  read(
    server: string,
    user: string,
    isLive?: () => boolean,
    pause?: YieldNow,
  ): Promise<SnapshotRead>;
  write(
    server: string,
    user: string,
    built: BuiltSnapshot,
    isLive?: () => boolean,
    pause?: YieldNow,
  ): Promise<boolean>;
}

interface Page<T> {
  readonly totalCount: number | null;
  readonly rows: readonly T[];
}

// A server is not trusted to stop. Every walk is capped, so a hostile or broken one cannot keep the app paging, or
// hold memory, for ever. A real library is far under every one of these.
/** Pages in one walk: a full page is 200 rows, so this is well over MAX_ROWS_PER_WALK / 200. */
export const MAX_PAGES_PER_WALK = 300;
/** Rows in one walk (one library's items, one library's series, the collections, one collection's members). */
export const MAX_ROWS_PER_WALK = 50_000;
/** Items over all libraries together. */
export const MAX_ITEMS_TOTAL = 200_000;
/** Series over all libraries together. */
export const MAX_SERIES_TOTAL = 200_000;
/** Requests in one load, over every walk. A real library needs a few hundred; this stops a server that pages for ever. */
export const MAX_REQUESTS_PER_LOAD = 5_000;
/**
 * Time one load may take, in the load clock's milliseconds. Checked between requests only: a request that never answers
 * is the transport's own timeout to end, not this budget's.
 */
export const MAX_LOAD_MS = 300_000;
/** Libraries the user can see. */
export const MAX_LIBRARIES = MAX_CHOSEN_LIBRARIES;
/** Collections read. More than this and the collections are left out (`collectionsSynced` false). */
export const MAX_COLLECTIONS = 5_000;
/** Collections whose members are read at once. Fire reads them one at a time; Jellyfin's ParentId takes one id, so no batch. */
const COLLECTION_CONCURRENCY = 4;
/** Collection members over all collections together. */
export const MAX_COLLECTION_MEMBERS_TOTAL = 200_000;

/** Plans in one load while the stored lineup keeps changing under it; after the last the load fails and the newer one stays. */
export const MAX_PLAN_ATTEMPTS = 3;

// Fixed errors: nothing the server sent goes into either.
const TOO_BIG = failure({ kind: "ServerError", causes: [] } as const);
const CANCELLED = failure({ kind: "Unknown", causes: [] } as const);
const SHORT = failure({ kind: "ServerError", causes: [] } as const);

// The libraries the kept library had items in, per store and account, for the fetches behind live TV to be held against. Every
// load makes its own source, so it is kept here and not on one. Filled by a read or a save of the kept library.
const heldLibraries = new WeakMap<
  StoredSnapshots,
  { readonly account: string; readonly ids: ReadonlySet<string> }
>();

// The newest load that stored its lineup, per keeper and account (a run read from the file stores none). A run from an older load still replans, but from the
// library that load read, so what it plans is not stored over the newer one. Kept here as `heldLibraries` is.
let loadsStarted = 0;
const newestStored = new WeakMap<
  StoredLineups,
  { readonly account: string; readonly order: number }
>();

function noteHeld(
  store: StoredSnapshots,
  server: string,
  user: string,
  built: BuiltSnapshot,
): void {
  heldLibraries.set(store, {
    account: `${server}/${user}`,
    ids: new Set(built.snapshot.items.map((i) => i.libraryId)),
  });
}

/** The most items and series of one load skipped for not decoding (Fire `MAX_SKIPPED_ITEMS`). */
export const MAX_SKIPPED_ITEMS = 20;

class Skips {
  /** How many were skipped. */
  count = 0;

  take(): boolean {
    if (this.count >= MAX_SKIPPED_ITEMS) return false;
    this.count++;
    return true;
  }
}

/** The most series of one library read by their own id, for episodes the series list did not cover (Fire `HIDDEN_LOOKUPS_PER_PASS`). */
export const MAX_HIDDEN_LOOKUPS = 200;

/** What one load may still spend: a count of requests and a deadline. Shared by every walk of the load. */
class Budget {
  private requests = 0;
  constructor(
    private readonly clock: () => number,
    private readonly deadline: number,
  ) {}

  /** Counts a request about to be sent; false (send nothing) once the load is over its requests or its time. */
  take(): boolean {
    if (this.requests >= MAX_REQUESTS_PER_LOAD) return false;
    if (this.clock() > this.deadline) return false;
    this.requests++;
    return true;
  }
}

/**
 * Every row of a paged call. The total comes with the first page only. The walk ends on a page with no rows, on a page
 * that adds no id it has not seen, or when the total is reached, so a server that lies about its total cannot keep it
 * going. A walk past a cap (pages, rows, a declared total over the row cap, or the load's `budget`) fails as `ServerError`. `live` is asked
 * before every request and after every answer: false stops the walk with nothing sent.
 */
async function pageAll<T>(
  fetchPage: (
    startIndex: number,
    limit: number,
  ) => Promise<ServerResult<Page<T>>>,
  idOf: (row: T) => string,
  onRows: (rows: number, total: number | null) => void,
  live: () => boolean,
  budget: Budget,
  maxRows: number = MAX_ROWS_PER_WALK,
  skips?: Skips,
  // Set for a fetch behind a lineup that plays: a list that ends short of the total the server gave is refused.
  whole: boolean = false,
): Promise<ServerResult<readonly T[]>> {
  const all: T[] = [];
  const seen = new Set<string>();
  let total: number | null = null;
  let start = 0;
  const skippedBefore = skips?.count ?? 0;
  // The page size in force, and the size this page alone is asked at (see `smaller`).
  let size = MAX_PAGE_SIZE;
  let asking = size;
  for (let pages = 0; ; pages++) {
    if (!live()) return CANCELLED;
    // The cap is on the rows asked for, so a walk made to use smaller pages keeps the same reach.
    const maxPages = MAX_PAGES_PER_WALK * (MAX_PAGE_SIZE / size);
    if (pages >= maxPages || !budget.take()) return TOO_BIG;
    const page = await fetchPage(start, asking);
    if (!live()) return CANCELLED;
    if (page.kind === "failure") {
      // Fire `fetchPage`: a page refused as too large (over the client's 1 MiB) is asked again at half the size, kept
      // for the rest of the walk; one that will not decode is halved down to the item that breaks it, which is skipped.
      const { kind, causes } = page.error;
      if (skips === undefined) return page;
      if (causes.includes(TOO_LARGE_CAUSE) && asking > 1) {
        size = Math.max(1, Math.floor(asking / 2));
        asking = size;
      } else if (kind === "NotJellyfin" && asking > 1) {
        asking = Math.floor(asking / 2);
      } else if (kind === "NotJellyfin" && skips.take()) {
        start += 1;
        asking = size;
      } else {
        return page;
      }
      continue;
    }
    asking = size;
    if (start === 0) {
      total = page.value.totalCount;
      if (total !== null && total > maxRows) return TOO_BIG;
    }
    let added = 0;
    for (const row of page.value.rows) {
      const id = idOf(row);
      if (seen.has(id)) continue;
      seen.add(id);
      all.push(row);
      added++;
    }
    if (all.length > maxRows) return TOO_BIG;
    onRows(all.length, total);
    start += page.value.rows.length;
    if (
      page.value.rows.length === 0 ||
      added === 0 ||
      (total !== null && start >= total)
    ) {
      // Fire's reconcile: a list whose size does not match what the server said changes nothing (a server still scanning,
      // or a drive that is away, must not empty the lineup that plays).
      const given = all.length + (skips?.count ?? 0) - skippedBefore;
      if (whole && total !== null && given < total) return SHORT;
      return ok(all);
    }
  }
}

// Lets the screen paint between the last network wait and the engine, which blocks the JS thread while it runs.
const paint = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Every id a collection member can be, among the CHOSEN libraries' content: the items (movies, episodes), their series, and the
 * seasons their episodes sit in. A box set may hold a whole series or a season, so series and season ids count as present.
 */
export function presentIds(
  content: readonly LibraryContent[],
): ReadonlySet<string> {
  const present = new Set<string>();
  for (const c of content) {
    for (const item of c.items) {
      present.add(item.id);
      if (item.seasonId !== null) present.add(item.seasonId);
    }
    for (const series of c.series) present.add(series.id);
  }
  return present;
}

/** The collections with only their members that are in `present`; a collection left with none is dropped. */
export function withPresentMembers(
  collections: readonly CollectionContent[],
  present: ReadonlySet<string>,
): readonly CollectionContent[] {
  const out: CollectionContent[] = [];
  for (const c of collections) {
    const members = c.members.filter((m) => present.has(m.id));
    if (members.length > 0) out.push({ ...c, members });
  }
  return out;
}

type Planned = Awaited<ReturnType<typeof planAndBuildAsync>>;

// What a load hands the screens, from a plan and the snapshot it was planned from.
function resultOf(
  planned: Planned,
  built: BuiltSnapshot,
  nowMs: bigint,
  snapshotMs: number,
  libraries: {
    readonly libraries: number;
    readonly listedLibraries: number;
    readonly selectionEmpty: boolean;
  },
): LineupResult {
  return {
    librarySize: built.fetched,
    itemCount: built.snapshot.items.length,
    finalised: planned.lineup.finalised,
    channels: planned.channels,
    timings: {
      // Paging and building the snapshot: the server wait is in here.
      snapshotMs,
      planMs: planned.timings.planMs,
      daysMs: planned.timings.daysMs,
    },
    lineup: planned.lineup,
    days: planned.days,
    library: planned.library,
    describe: planned.describe,
    daysAt: planned.daysAt,
    prepareDays: planned.prepareDays,
    // The snapshot stays in hand, so the Channels screen can replan on close without fetching anything again.
    boundaryMs: planned.boundaryMs,
    replanAsync: planned.replanAsync,
    edit: planned.edit,
    source: "server",
    nowMs,
    counts: {
      ...libraries,
      fetched: built.fetched,
      items: built.snapshot.items.length,
      series: built.snapshot.series.size,
      collections: built.snapshot.collections.size,
      collectionsSynced: built.snapshot.collectionsSynced,
      dropped: built.dropped,
    },
  };
}

export class ServerLineupSource implements LineupSource {
  readonly kind = "server";

  // Dropped when a load is cancelled: a cancelled source holds no token and sends nothing more.
  private session: Session | null;

  /**
   * `readChoices` gives the viewer's stored channel choices for a server and user (planner IDs); omitted, the lineup is the
   * planner's alone. It is handed in so this file names no storage API (noStorage.test.ts).
   */
  constructor(
    private readonly server: MediaServer,
    session: Session,
    /**
     * What to build the lineup from, REQUIRED and explicit: `{ kind: "all" }` loads every library the server lists (the demo and
     * test callers say so on purpose), `{ kind: "chosen", ids }` loads the viewer's choice (`libraries/librarySelection.ts`). A
     * choice can only NARROW what loads: it is intersected with what the server lists now, an id the server no longer has is
     * ignored, and when none is left NOTHING loads (an empty lineup, flagged `selectionEmpty`), never everything.
     */
    private readonly selection: LibrarySelection,
    private readonly readChoices?: (
      server: string,
      user: string,
    ) => Promise<ViewerChoices>,
    /** How the days build is paced; tests give their own pause and clock, the app leaves it to the defaults. */
    private readonly pacing: Partial<StepOptions> = {},
    /**
     * The stored lineup (Fire's `LineupService`): the plan refreshes it instead of planning from nothing, and what it plans
     * is stored. Omitted, or a device with nowhere to keep it: planned from nothing every start, as before.
     */
    private readonly lineups?: StoredLineups,
    /**
     * The kept library snapshot (Fire's Room cache): written (`afterShown`) after a load that fetched the whole library, and what
     * `loadStored` plans the stored lineup from at a launch. Omitted, or a device with nowhere to keep it: nothing is kept, as before.
     */
    private readonly snapshots?: StoredSnapshots,
    /**
     * The built days kept beside them (Fire's `PersistedDays`): `loadStored` takes today's days from here, with no planner and no pool
     * pass, when they are the ones for the stored lineup and snapshot; a load keeps the days it builds, once its snapshot is kept.
     * Omitted, or a device with nowhere to keep them: every launch builds as before.
     */
    private readonly days?: StoredDays,
    /**
     * The "Use my collections" switch the viewer changed at library setup (`PlanArgs.useMyCollections`); omitted when it was not
     * changed, and then the lineup keeps its own flag.
     */
    private useMyCollections?: boolean,
    /** Removes the v1 choices of a server and user, at a reset of the stored lineup; handed in as `readChoices` is. */
    private readonly forgetChoices?: (
      server: string,
      user: string,
    ) => Promise<unknown>,
    /** The days repaired for removed libraries (data/removedLibraries.ts), laid over what a load builds. */
    private readonly repairs?: Pick<RepairKeeper, "read" | "write">,
  ) {
    this.session = session;
  }

  private stored: Promise<StoredSnapshot | null> | null = null;

  /**
   * The snapshot kept from an earlier start, or null: none, another account's, one that does not read, one built from other
   * libraries than the ones chosen now, or a source with no chosen libraries or no store. It is what `loadStored` plans from at a
   * launch; a load plans from the fetch it makes. Read once per source.
   * Never rejects.
   */
  storedSnapshot(isLive?: () => boolean): Promise<StoredSnapshot | null> {
    this.stored ??= this.readStored(isLive);
    return this.stored;
  }

  private async readStored(
    isLive?: () => boolean,
  ): Promise<StoredSnapshot | null> {
    const { session, snapshots, selection } = this;
    const word = (w: string): null => {
      trace("snapshot:read", w);
      return null;
    };
    if (snapshots === undefined || session === null) return null;
    const server = plannerId(session.server.id.value);
    const user = plannerId(session.userId.value);
    if (server === null || user === null) return null;
    let read: SnapshotRead;
    try {
      read = await snapshots.read(server, user, isLive);
    } catch {
      return word("failed");
    }
    if (read.kind !== "present") return word(read.kind);
    noteHeld(snapshots, server, user, read.snapshot.built);
    // Only the libraries the viewer chose now: a snapshot of other libraries would plan the wrong lineup.
    if (selection.kind !== "chosen") return word("selection");
    const wanted = new Set(selection.ids);
    const same =
      read.snapshot.libraries.length === wanted.size &&
      read.snapshot.libraries.every((id) => wanted.has(id));
    if (!same) return word("selection");
    trace("snapshot:read", "present");
    return read.snapshot;
  }

  // The series that episodes name and no series list returned (a show split over folders, Fire `readHiddenSeries`, #604):
  // without it the show's rating, genres and studios are unknown to the channel rules. One request per show, in order of id.
  private async hiddenSeries(
    items: readonly MediaItem[],
    listed: readonly (readonly SeriesInfo[])[],
    live: () => boolean,
    budget: Budget,
  ): Promise<ServerResult<readonly SeriesInfo[]>> {
    const known = new Set(listed.flatMap((l) => l.map((s) => s.id)));
    const wanted = new Set<CanonicalId>();
    for (const item of items) {
      const id = item.seriesId;
      if (item.kind === "Episode" && id !== null && !known.has(id)) {
        wanted.add(id);
      }
    }
    const found: SeriesInfo[] = [];
    let timeouts = 0;
    for (const id of [...wanted].sort().slice(0, MAX_HIDDEN_LOOKUPS)) {
      if (!live() || this.session === null) return CANCELLED;
      // Best effort: with the load's requests or time spent, the rest stay unread.
      if (!budget.take()) break;
      const read = await this.server.seriesById(this.session, itemId(id));
      if (read.kind === "ok") {
        timeouts = 0;
        if (read.value !== null) found.push(read.value);
        continue;
      }
      const { kind } = read.error;
      // One slow read is that show's problem; a second in a row says the server is not answering.
      timeouts = kind === "Timeout" ? timeouts + 1 : 0;
      if (stopsSync(kind) && timeouts !== 1) return read;
    }
    return ok(found);
  }

  // Whether the kept library had items in `id`. Read here when nothing in this process has read or saved it yet.
  private async hadItems(id: string, live: () => boolean): Promise<boolean> {
    const { session, snapshots } = this;
    if (snapshots === undefined || session === null) return false;
    const account = `${plannerId(session.server.id.value)}/${plannerId(session.userId.value)}`;
    if (heldLibraries.get(snapshots)?.account !== account) {
      await this.storedSnapshot(live);
    }
    const held = heldLibraries.get(snapshots);
    return held?.account === account && held.ids.has(id);
  }

  async load(args: LoadArgs): Promise<ServerResult<LineupResult>> {
    const result = await this.run(args);
    if (args.isCurrent?.() === false) this.session = null;
    return result;
  }

  private async run(args: LoadArgs): Promise<ServerResult<LineupResult>> {
    const order = ++loadsStarted;
    const { server, session } = this;
    const live = (): boolean =>
      this.session !== null && (args.isCurrent?.() ?? true);
    if (session === null || !live()) {
      this.session = null;
      return CANCELLED;
    }
    const progress: {
      -readonly [K in keyof Omit<LoadProgress, "phase">]: LoadProgress[K];
    } = {
      libraries: 0,
      items: 0,
      itemsTotal: null,
      series: 0,
      collections: 0,
    };
    const report = (phase: LoadProgress["phase"]): void =>
      args.onProgress?.({ phase, ...progress });
    const t0 = args.clock();
    // A refresh behind the screen idles between slices; a load the viewer waits on does not (data/yieldNow.ts, #462).
    const idle = args.background ? backgroundYield : undefined;
    const pacing: Partial<StepOptions> = {
      ...this.pacing,
      pause: this.pacing.pause ?? idle,
    };
    const budget = new Budget(args.clock, t0 + MAX_LOAD_MS);

    report("libraries");
    if (!budget.take()) return TOO_BIG;
    const libraries = await server.libraries(session);
    if (!live()) return CANCELLED;
    if (libraries.kind === "failure") return libraries;
    const chosen =
      this.selection.kind === "all"
        ? libraries.value
        : chosenLibraries(libraries.value, this.selection.ids);
    // The cap is on what is LOADED: a server with more libraries still works when the viewer chose up to the cap.
    if (chosen.length > MAX_LIBRARIES) return TOO_BIG;
    const selectionEmpty =
      this.selection.kind === "chosen" && chosen.length === 0;
    progress.libraries = chosen.length;

    const content: LibraryContent[] = [];
    const skips = new Skips();
    let itemsBefore = 0;
    // What the libraries walked so far hold, by the totals the server gave; null once one gave none.
    let totalBefore: number | null = 0;
    let seriesBefore = 0;
    for (const library of chosen) {
      if (!live()) return CANCELLED;
      report("items");
      let libraryTotal: number | null = null;
      const items = await pageAll<MediaItem>(
        async (start, limit) => {
          const page = await server.libraryItems(
            session,
            library,
            start,
            limit,
          );
          return page.kind === "ok"
            ? ok({ totalCount: page.value.totalCount, rows: page.value.items })
            : page;
        },
        (m) => m.id,
        (n, total) => {
          progress.items = itemsBefore + n;
          libraryTotal = total;
          progress.itemsTotal =
            total === null || totalBefore === null ? null : totalBefore + total;
          report("items");
        },
        live,
        budget,
        Math.min(MAX_ROWS_PER_WALK, MAX_ITEMS_TOTAL - itemsBefore),
        skips,
        args.background,
      );
      if (items.kind === "failure") return items;
      // Fire's reconcile: a library that had items and now lists none changes nothing behind live TV (rescanning, or a drive
      // that is away). Unticking it in Libraries is how a library emptied on purpose is dropped.
      if (args.background && items.value.length === 0) {
        // The same refusal as a list that ends short (`SHORT`).
        if (await this.hadItems(library.id, live)) return SHORT;
      }
      itemsBefore = progress.items;
      totalBefore =
        libraryTotal === null || totalBefore === null
          ? null
          : totalBefore + libraryTotal;

      report("series");
      const series = await pageAll<SeriesInfo>(
        async (start, limit) => {
          const page = await server.librarySeries(
            session,
            library,
            start,
            limit,
          );
          return page.kind === "ok"
            ? ok({ totalCount: page.value.totalCount, rows: page.value.series })
            : page;
        },
        (x) => x.id,
        (n) => {
          progress.series = seriesBefore + n;
          report("series");
        },
        live,
        budget,
        Math.min(MAX_ROWS_PER_WALK, MAX_SERIES_TOTAL - seriesBefore),
        skips,
        args.background,
      );
      if (series.kind === "failure") return series;
      seriesBefore = progress.series;
      const hidden = await this.hiddenSeries(
        items.value,
        [...content.map((c) => c.series), series.value],
        live,
        budget,
      );
      if (hidden.kind === "failure") return hidden;
      content.push({
        library,
        items: items.value,
        series: [...series.value, ...hidden.value],
      });
    }

    // Debug builds only: how many items and series would not decode.
    if (skips.count > 0) trace("load:skipped", undefined, skips.count);

    // Collections are soft: a server that cannot list them still gives a lineup, with the engine told it never saw
    // them (`collectionsSynced` false). A token that has gone bad would have failed the item calls above already.
    report("collections");
    // Nothing chosen is still on the server: nothing is read, not even its collections.
    const read = selectionEmpty
      ? { collections: [], complete: true }
      : await this.collections(progress, report, live, budget);
    const listed = read?.collections ?? null;
    // With a selection, a collection is a collection OF THE CHOSEN LIBRARIES: only members among what was just fetched from them
    // (`presentIds`, not the built snapshot) count, and one left with none is dropped, so a box set that sits in an unchosen library
    // makes no collection and lends its name to nothing. (The server lists boxsets across the whole library tree. The engine
    // matches a collection's members against the pool's items, so an unknown member id never selects anything; what the filter
    // really keeps out is the collection itself and its NAME.)
    const collections =
      listed === null || this.selection.kind === "all"
        ? listed
        : withPresentMembers(listed, presentIds(content));
    if (!live()) return CANCELLED;

    const built: BuiltSnapshot = {
      ...buildSnapshot({
        libraries: content,
        collections: collections ?? [],
        // Not synced when one could not be read: the stored lineup keeps its channel, and the kept library stays.
        collectionsSynced: read?.complete === true,
      }),
      // Which fetch this is: the snapshot kept and the days kept from it carry it, so one is never read with the other's.
      stamp: args.nowMs.toString(),
    };
    const t1 = args.clock();

    const serverId = plannerId(session.server.id.value);
    const userId = plannerId(session.userId.value);
    if (serverId === null || userId === null) {
      return failure({ kind: "Unknown", causes: [] });
    }
    if (!live()) return CANCELLED;
    // The library kept for the next start is written once the screen is up (`afterShown`). Not for a selection of nothing or a library
    // that gave no items (a failed load is not an empty library: the snapshot kept stays), nor when the collections were not all read
    // (the kept one may hold them all). The days built from it are kept under the same conditions, once it is.
    const keepable =
      this.snapshots !== undefined &&
      !selectionEmpty &&
      built.snapshot.items.length > 0 &&
      built.snapshot.collectionsSynced;
    const dayContext: DayContext | null =
      keepable && this.days !== undefined && built.stamp !== undefined
        ? {
            server: serverId,
            user: userId,
            libraries: chosen.map((library) => library.id),
            stamp: built.stamp,
          }
        : null;
    report("planning");
    await paint();
    if (!live()) return CANCELLED;
    let planned: Planned;
    for (let attempt = 1; ; attempt++) {
      this.keeping = null;
      this.pendingDays = [];
      // The stored lineup carries the viewer's marks (owner decision #232). A start that fails is no stored lineup and no write.
      let start: LineupStart | null = null;
      if (this.lineups !== undefined) {
        try {
          start = await this.lineups.start(serverId, userId, idle);
        } catch {
          start = null;
        }
      }
      if (!live()) return CANCELLED;
      // A finalised stored lineup is not refreshed from a snapshot with no items: that is a library that did not load (or a
      // selection of nothing), not an empty one, and the file is left as it is (Fire keeps the lineup as rolled; here the screens
      // already show `selectionEmpty` from a plan from nothing).
      const stored =
        start?.lineup != null && built.snapshot.items.length > 0 ? start : null;
      const moveMarkerMs = start?.moveMarkerMs ?? null;
      // The days name the marker they were built under (the keeper records it once per account).
      if (dayContext !== null) dayContext.moveMarkerMs = moveMarkerMs;
      const canSave =
        start !== null &&
        start.writable &&
        (start.lineup === null || stored !== null);
      // The viewer's choices (v1) are read only when no stored lineup governs: the first start after this change (they become the
      // lineup's marks when it is saved), a stored file that is newer or does not read, and an account with nothing stored. A
      // choices reader that fails means no choices: the planner's own lineup, never a failed load.
      let choices: ViewerChoices = [];
      if (stored === null && this.readChoices !== undefined) {
        try {
          choices = await this.readChoices(serverId, userId);
        } catch {
          choices = [];
        }
      }
      if (!live()) return CANCELLED;
      // A change stored while this plan is made: it stops at its next step, before the days are built for nothing.
      const outdated = (): boolean =>
        canSave &&
        start !== null &&
        this.lineups?.changedSince(serverId, userId, start.revision) === true;
      // The days are built channel by channel with a pause between them, so the JS thread answers while a big library plans.
      // A load given up meanwhile stops at its next step, and nothing it throws then reaches a newer load.
      try {
        planned = await planAndBuildAsync(
          built.snapshot,
          built.names,
          {
            choices,
            server: serverId,
            user: userId,
            nowMs: args.nowMs,
            offsetMinutes: args.offsetMinutes,
            moveMarkerMs,
            collectionNames: built.collectionNames,
            // The pass failed: do not hold the first lineup back for one that is not coming.
            withoutCollections: !built.snapshot.collectionsSynced,
            useMyCollections: this.useMyCollections,
            clock: args.clock,
            stored:
              stored?.lineup == null
                ? null
                : { lineup: stored.lineup, meta: stored.meta },
            libraries: chosen.map((library) => library.id),
            onReplanned: canSave
              ? (lineup, meta) =>
                  this.store(serverId, userId, lineup, meta, idle)
              : undefined,
            port: canSave ? this.port(serverId, userId, order) : undefined,
            onDays:
              dayContext === null
                ? undefined
                : (lineup, atMs, days) =>
                    this.noteDays(dayContext, lineup, atMs, days),
          },
          { ...pacing, isLive: () => live() && !outdated() },
        );
      } catch (e) {
        if (isStepsCancelled(e) && live() && outdated()) {
          if (attempt < MAX_PLAN_ATTEMPTS) continue;
          return CANCELLED;
        }
        if (isStepsCancelled(e) || !live()) {
          // Debug builds only: why a build ended without a lineup (fixed words).
          trace(
            "load:dropped",
            isStepsCancelled(e) ? "cancelled" : errorClass(e),
          );
          return CANCELLED;
        }
        throw e;
      }
      if (!live()) return CANCELLED;
      if (canSave && start !== null) {
        // The screen paints before the encode and the read-back check, which run in one slice.
        await paint();
        if (!live()) return CANCELLED;
        const saved = await this.store(
          serverId,
          userId,
          planned.lineup,
          planned.meta,
          idle,
          start.revision,
        );
        // Edited since it was read (a channel change, Reset channels): plan again from what is stored now.
        if (saved === "changed") {
          if (attempt < MAX_PLAN_ATTEMPTS) continue;
          // An outdated plan nobody stored is not a result: the caller keeps what it has, and Settings does not say "Saved".
          return CANCELLED;
        }
        if (saved === true && this.lineups !== undefined) {
          const account = `${serverId}/${userId}`;
          const last = newestStored.get(this.lineups);
          if (last?.account !== account || last.order < order) {
            newestStored.set(this.lineups, { account, order });
          }
        }
      }
      break;
    }
    this.toKeep = keepable
      ? { server: serverId, user: userId, built, days: dayContext }
      : null;
    return ok(
      await this.repaired(
        resultOf(planned, built, args.nowMs, t1 - t0, {
          libraries: chosen.length,
          listedLibraries: libraries.value.length,
          selectionEmpty,
        }),
        session,
      ),
    );
  }

  private toKeep: {
    readonly server: CanonicalId;
    readonly user: CanonicalId;
    readonly built: BuiltSnapshot;
    readonly days: DayContext | null;
  } | null = null;

  // The days the current load built, held until its snapshot is kept (the days name the snapshot they were built from, so they are
  // not written before it is), and then kept as they are built (`noteDays`). Fire writes a cold build's days in the background.
  private pendingDays: {
    readonly ctx: DayContext;
    readonly lineup: Lineup;
    readonly atMs: bigint;
    readonly days: readonly ChannelDay[];
  }[] = [];
  private keeping: {
    readonly ctx: DayContext;
    readonly live: () => boolean;
  } | null = null;
  private daySaves: Promise<unknown> = Promise.resolve();

  async afterShown(isLive: () => boolean): Promise<void> {
    const kept = this.toKeep;
    this.toKeep = null;
    if (kept === null || !isLive()) return;
    const written = await this.keep(kept.server, kept.user, kept.built, isLive);
    if (!written || kept.days === null || !isLive()) return;
    this.keeping = { ctx: kept.days, live: isLive };
    const waiting = this.pendingDays.filter((p) => p.ctx === kept.days);
    this.pendingDays = [];
    for (const p of waiting) this.saveDays(p.ctx, p.lineup, p.atMs, p.days);
    await this.daySaves;
  }

  // A set of days a plan built (plan.ts `onDays`): kept at once when the snapshot it was built from is, else when it is.
  private noteDays(
    ctx: DayContext,
    lineup: Lineup,
    atMs: bigint,
    days: readonly ChannelDay[],
  ): void {
    if (this.keeping?.ctx === ctx) {
      this.saveDays(ctx, lineup, atMs, days);
      return;
    }
    this.pendingDays = [
      ...this.pendingDays.slice(-(KEEP_SETS - 1)),
      { ctx, lineup, atMs, days },
    ];
  }

  // One write at a time, behind the screen. A failure is days not kept: the next start builds.
  private saveDays(
    ctx: DayContext,
    lineup: Lineup,
    atMs: bigint,
    days: readonly ChannelDay[],
  ): void {
    const store = this.days;
    const live = this.keeping?.live;
    if (store === undefined || live === undefined) return;
    this.daySaves = this.daySaves
      .then(() =>
        live()
          ? saveDays(store, ctx, lineup, atMs, days, {
              ...this.pacing,
              isLive: live,
            })
          : false,
      )
      .catch(() => false);
  }

  async loadStored(args: LoadArgs): Promise<LineupResult | null> {
    try {
      return await this.fromStored(args);
    } catch (e) {
      trace("launch:stored", isStepsCancelled(e) ? "cancelled" : "failed");
      return null;
    }
  }

  // The stored lineup planned again from the kept library (Fire: `LineupService` loads, then the refresh runs). Nothing is sent to the
  // server, nothing is stored (the fetch that follows stores), and every stored thing has to be this account's and this choice's.
  private async fromStored(args: LoadArgs): Promise<LineupResult | null> {
    const order = ++loadsStarted;
    const { session, selection, lineups } = this;
    const live = (): boolean =>
      this.session !== null && (args.isCurrent?.() ?? true);
    if (session === null || lineups === undefined) return null;
    if (selection.kind !== "chosen" || !live()) return null;
    const serverId = plannerId(session.server.id.value);
    const userId = plannerId(session.userId.value);
    if (serverId === null || userId === null) return null;
    // The lineup first: a first run has none, and then the library file is not read at all.
    const start = await lineups.start(serverId, userId);
    if (start.lineup === null || !live()) return null;
    const kept = await this.storedSnapshot(live);
    if (kept === null || !live()) return null;
    // A lineup planned from other libraries than the library kept (the last start stored one and not the other) is not mixed with it.
    const planned = start.meta.plannedLibraries;
    if (
      planned !== null &&
      planned.length > 0 &&
      [...planned].sort().join() !== [...kept.libraries].sort().join()
    ) {
      trace("launch:stored", "libraries");
      return null;
    }
    const { built } = kept;
    const planArgs = {
      choices: [],
      server: serverId,
      user: userId,
      nowMs: args.nowMs,
      offsetMinutes: args.offsetMinutes,
      moveMarkerMs: start.moveMarkerMs,
      collectionNames: built.collectionNames,
      withoutCollections: !built.snapshot.collectionsSynced,
      useMyCollections: this.useMyCollections,
      clock: args.clock,
      stored: { lineup: start.lineup, meta: start.meta },
      libraries: kept.libraries,
      onReplanned: start.writable
        ? (lineup: Lineup, meta: RefreshMeta) =>
            this.store(serverId, userId, lineup, meta)
        : undefined,
      port: start.writable ? this.port(serverId, userId, order) : undefined,
    };
    const pacing = { ...this.pacing, isLive: live };
    // The days kept for this lineup and this snapshot (Fire's `PersistedDays`): shown as they are, with no planner run and no pool pass.
    // The fetch behind the screen plans and builds again, and keeps its days. No days, or days that are not these (another lineup,
    // another snapshot, a day that has passed, a file that does not read), is the plan as before.
    const days = this.days;
    const stamp = built.stamp;
    let result: Planned | null = null;
    if (days !== undefined && stamp !== undefined) {
      const ctx: DayContext = {
        server: serverId,
        user: userId,
        libraries: kept.libraries,
        stamp,
        moveMarkerMs: start.moveMarkerMs,
      };
      result = await planFromStoredDays(
        built.snapshot,
        built.names,
        planArgs,
        (lineup) => loadDays(days, ctx, lineup, args.nowMs, pacing),
      );
      if (result !== null) {
        trace("launch:stored", "days");
      }
    }
    result ??= await planAndBuildAsync(
      built.snapshot,
      built.names,
      planArgs,
      pacing,
    );
    if (!live()) return null;
    trace("launch:stored", "used");
    return this.repaired(
      resultOf(result, built, args.nowMs, 0, {
        libraries: kept.libraries.length,
        listedLibraries: kept.libraries.length,
        selectionEmpty: false,
      }),
      session,
    );
  }

  private async repaired(
    run: LineupResult,
    session: Session,
  ): Promise<LineupResult> {
    const record = decodeRepairs(
      (await this.repairs?.read()) ?? null,
      session.server.id.value,
      session.userId.value,
    );
    return record === null
      ? run
      : repairedRun(run, record, () => void this.repairs?.write(null));
  }

  // Keeps the fetched library; a refusal or a fault is a snapshot not kept, never a failed load.
  private async keep(
    server: string,
    user: string,
    built: BuiltSnapshot,
    live: () => boolean,
  ): Promise<boolean> {
    try {
      const kept = await this.snapshots?.write(
        server,
        user,
        built,
        live,
        backgroundYield,
      );
      trace("snapshot:save", kept === true ? "saved" : "failed");
      if (kept === true && this.snapshots !== undefined) {
        noteHeld(this.snapshots, server, user, built);
      }
      return kept === true;
    } catch {
      // Nothing to do: the next start fetches again.
      return false;
    }
  }

  // The account's stored lineup as a run's edits and replans use it (`PlanArgs.port`).
  private port(
    server: string,
    user: string,
    order: number,
  ): LineupPort | undefined {
    const lineups = this.lineups;
    if (lineups === undefined) return undefined;
    const forget = this.forgetChoices;
    return {
      superseded: () => {
        const last = newestStored.get(lineups);
        return last?.account === `${server}/${user}` && last.order > order;
      },
      forgetChoices: forget && (() => forget(server, user)),
      read: async () => {
        const { lineup, meta, revision } = await lineups.start(server, user);
        return lineup === null ? null : { lineup, meta, revision };
      },
      edit: async (edit, nowMs) => {
        const done = await lineups.edit(
          server,
          user,
          (lineup, moveMarkerMs) => {
            const now = rolled(lineup, nowMs, moveMarkerMs);
            return LineupEdits.apply(
              now,
              edit,
              nowMs,
              nextBoundary(nowMs, now.utcOffsetMinutes, now.serverId),
            );
          },
        );
        // The stored switch governs from here: a later load must not put the setup one back over it.
        if (done.kind === "saved" && edit.kind === "useMyCollections") {
          this.useMyCollections = undefined;
        }
        return done;
      },
      save: async (lineup, meta, since) =>
        (await this.store(server, user, lineup, meta, undefined, since)) ??
        false,
    };
  }

  // Stores what was planned; a refusal or a fault is a lineup not stored (the one in use is the one planned), never a failed load.
  // `since` is the refresh's: a channel change's own save leaves it out and always writes.
  private async store(
    server: string,
    user: string,
    lineup: Lineup,
    meta: RefreshMeta,
    pause?: YieldNow,
    since?: number,
  ): Promise<boolean | "changed" | undefined> {
    try {
      return await this.lineups?.save(server, user, lineup, meta, pause, since);
    } catch {
      // Nothing to do: the next start plans again.
      return false;
    }
  }

  /** Every collection with its members, or null if any call failed. */
  private async collections(
    progress: { collections: number },
    report: (phase: LoadProgress["phase"]) => void,
    live: () => boolean,
    budget: Budget,
  ): Promise<{
    readonly collections: readonly CollectionContent[];
    /** False when a collection's members could not be read: the rest are here. */
    readonly complete: boolean;
  } | null> {
    const { server, session } = this;
    if (session === null) return null;
    const infos = await pageAll<CollectionInfo>(
      async (start) => {
        const page = await server.collections(session, start, MAX_PAGE_SIZE);
        return page.kind === "ok"
          ? ok({
              totalCount: page.value.totalCount,
              rows: page.value.collections,
            })
          : page;
      },
      (c) => c.id,
      () => undefined,
      live,
      budget,
      MAX_COLLECTIONS,
    );
    // Too many (or a failed call) leaves the collections out, not the lineup.
    if (infos.kind === "failure") return null;
    let done = 0;
    let failed = 0;
    const result = await mapBounded(
      infos.value,
      COLLECTION_CONCURRENCY,
      async (info): Promise<CollectionContent | null | false> => {
        if (!live()) return false;
        const members = await pageAll<CollectionMember>(
          async (start) => {
            const page = await server.collectionMembers(
              session,
              itemId(info.id),
              start,
              MAX_PAGE_SIZE,
            );
            return page.kind === "ok"
              ? ok({
                  totalCount: page.value.totalCount,
                  rows: page.value.members,
                })
              : page;
          },
          (m) => m.id,
          () => undefined,
          live,
          budget,
        );
        if (members.kind === "failure") {
          // Fire's collection pass: a collection the server cannot list is skipped and the rest are read. Anything else (a
          // refused token, no connection, a cap) ends the pass. A 5xx is the server not listing it.
          if (members === TOO_BIG || members.error.kind !== "ServerError") {
            return false;
          }
          failed++;
          return null;
        }
        progress.collections = ++done;
        report("collections");
        return { info, members: members.value };
      },
    );
    if (result === false) return null;
    const read = result.filter((c): c is CollectionContent => c !== null);
    let memberRows = 0;
    for (const c of read) memberRows += c.members.length;
    if (memberRows > MAX_COLLECTION_MEMBERS_TOTAL) return null;
    return { collections: read, complete: failed === 0 };
  }
}
