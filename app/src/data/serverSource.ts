import {
  failure,
  itemId,
  ok,
  MAX_PAGE_SIZE,
  type MediaServer,
  type ServerResult,
  type Session,
} from "@stationbreak/core";
import type {
  CollectionInfo,
  CollectionMember,
  MediaItem,
  SeriesInfo,
} from "@stationbreak/core/src/model/types";
import type {
  LineupResult,
  LineupSource,
  LoadArgs,
  LoadProgress,
} from "./lineupSource";
import { planAndBuild } from "./plan";
import {
  buildSnapshot,
  plannerId,
  type CollectionContent,
  type LibraryContent,
} from "./snapshotBuilder";

// The server path: pages the signed-in user's libraries through `MediaServer`, builds the `RuleSnapshot`, plans the
// lineup and builds today's channel days. Nothing is read from or written to storage, and nothing but counts leaves
// this file in a progress callback or an error.

interface Page<T> {
  readonly totalCount: number | null;
  readonly rows: readonly T[];
}

/**
 * Every row of a paged call. The total comes with the first page only; a page with no rows ends the walk, so a server
 * that lies about its total cannot keep it going.
 */
async function pageAll<T>(
  fetchPage: (startIndex: number) => Promise<ServerResult<Page<T>>>,
  onRows: (total: number) => void,
): Promise<ServerResult<readonly T[]>> {
  const all: T[] = [];
  let total: number | null = null;
  for (let start = 0; ;) {
    const page = await fetchPage(start);
    if (page.kind === "failure") return page;
    if (start === 0) total = page.value.totalCount;
    all.push(...page.value.rows);
    onRows(all.length);
    start += page.value.rows.length;
    if (page.value.rows.length === 0 || (total !== null && start >= total)) {
      return ok(all);
    }
  }
}

// Lets the screen paint between the last network wait and the engine, which blocks the JS thread while it runs.
const paint = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0));

export class ServerLineupSource implements LineupSource {
  readonly kind = "server";

  constructor(
    private readonly server: MediaServer,
    private readonly session: Session,
  ) {}

  async load(args: LoadArgs): Promise<ServerResult<LineupResult>> {
    const { server, session } = this;
    const progress = { libraries: 0, items: 0, series: 0, collections: 0 };
    const report = (phase: LoadProgress["phase"]): void =>
      args.onProgress?.({ phase, ...progress });
    const t0 = args.clock();

    report("libraries");
    const libraries = await server.libraries(session);
    if (libraries.kind === "failure") return libraries;
    progress.libraries = libraries.value.length;

    const content: LibraryContent[] = [];
    let itemsBefore = 0;
    let seriesBefore = 0;
    for (const library of libraries.value) {
      report("items");
      const items = await pageAll<MediaItem>(
        async (start) => {
          const page = await server.libraryItems(
            session,
            library,
            start,
            MAX_PAGE_SIZE,
          );
          return page.kind === "ok"
            ? ok({ totalCount: page.value.totalCount, rows: page.value.items })
            : page;
        },
        (n) => {
          progress.items = itemsBefore + n;
          report("items");
        },
      );
      if (items.kind === "failure") return items;
      itemsBefore = progress.items;

      report("series");
      const series = await pageAll<SeriesInfo>(
        async (start) => {
          const page = await server.librarySeries(
            session,
            library,
            start,
            MAX_PAGE_SIZE,
          );
          return page.kind === "ok"
            ? ok({ totalCount: page.value.totalCount, rows: page.value.series })
            : page;
        },
        (n) => {
          progress.series = seriesBefore + n;
          report("series");
        },
      );
      if (series.kind === "failure") return series;
      seriesBefore = progress.series;
      content.push({ library, items: items.value, series: series.value });
    }

    // Collections are soft: a server that cannot list them still gives a lineup, with the engine told it never saw
    // them (`collectionsSynced` false). A token that has gone bad would have failed the item calls above already.
    report("collections");
    const collections = await this.collections(progress, report);

    const built = buildSnapshot({
      libraries: content,
      collections: collections ?? [],
      collectionsSynced: collections !== null,
    });
    const t1 = args.clock();

    const serverId = plannerId(session.server.id.value);
    const userId = plannerId(session.userId.value);
    if (serverId === null || userId === null) {
      return failure({ kind: "Unknown", causes: [] });
    }
    report("planning");
    await paint();
    const planned = planAndBuild(built.snapshot, built.names, {
      server: serverId,
      user: userId,
      nowMs: args.nowMs,
      offsetMinutes: args.offsetMinutes,
      collectionNames: built.collectionNames,
      // The pass failed: do not hold the first lineup back for one that is not coming.
      withoutCollections: !built.snapshot.collectionsSynced,
      clock: args.clock,
    });
    return ok({
      librarySize: built.fetched,
      itemCount: built.snapshot.items.length,
      finalised: planned.lineup.finalised,
      channels: planned.channels,
      timings: {
        // Paging and building the snapshot: the server wait is in here.
        snapshotMs: t1 - t0,
        planMs: planned.timings.planMs,
        daysMs: planned.timings.daysMs,
      },
      lineup: planned.lineup,
      days: planned.days,
      source: "server",
      nowMs: args.nowMs,
      counts: {
        libraries: libraries.value.length,
        fetched: built.fetched,
        items: built.snapshot.items.length,
        series: built.snapshot.series.size,
        collections: built.snapshot.collections.size,
        collectionsSynced: built.snapshot.collectionsSynced,
        dropped: built.dropped,
      },
    });
  }

  /** Every collection with its members, or null if any call failed. */
  private async collections(
    progress: { collections: number },
    report: (phase: LoadProgress["phase"]) => void,
  ): Promise<readonly CollectionContent[] | null> {
    const { server, session } = this;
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
      () => undefined,
    );
    if (infos.kind === "failure") return null;
    const result: CollectionContent[] = [];
    for (const info of infos.value) {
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
        () => undefined,
      );
      if (members.kind === "failure") return null;
      result.push({ info, members: members.value });
      progress.collections = result.length;
      report("collections");
    }
    return result;
  }
}
