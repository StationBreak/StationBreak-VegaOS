import type { Library, ServerResult } from "@stationbreak/core";
import {
  LibraryChoices,
  type ChangeResult,
  type ChoicesDeps,
} from "./libraryChoices";
import { rowStatusText } from "./libraryRows";

const A = "a".repeat(32);
const B = "b".repeat(32);
const C = "c".repeat(32);
const lib = (id: string, name: string): Library =>
  ({ id, name, kind: "Movies" }) as unknown as Library;
const LISTED = [lib(A, "Films"), lib(B, "Shows"), lib(C, "Music")];
const ok = (value: readonly Library[]): ServerResult<readonly Library[]> => ({
  kind: "ok",
  value,
});

/** A deferred: a test settles each change and listing itself, so it decides what is out when. */
function later<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}
const flush = () => new Promise<void>((r) => setImmediate(r));

function make() {
  const listings: ReturnType<typeof later<ServerResult<readonly Library[]>>>[] =
    [];
  const changes: {
    ticked: ReadonlySet<string>;
    settle: (r: ChangeResult) => void;
    stored: () => void;
  }[] = [];
  const onSessionLost = jest.fn();
  const deps: ChoicesDeps = {
    list: () => {
      const d = later<ServerResult<readonly Library[]>>();
      listings.push(d);
      return d.promise;
    },
    change: (ticked, _previous, stored) => {
      const d = later<ChangeResult>();
      changes.push({ ticked, settle: d.resolve, stored });
      return d.promise;
    },
    onSessionLost,
  };
  const choices = new LibraryChoices(deps);
  const open = async (stored: ReadonlySet<string> | null = new Set([A])) => {
    choices.open(stored);
    listings[listings.length - 1].resolve(ok(LISTED));
    await flush();
  };
  return { choices, listings, changes, onSessionLost, open };
}

describe("Settings, Libraries: opening", () => {
  it("is loading until the server answers, then lists its libraries ticked as stored", async () => {
    const { choices, listings } = make();
    choices.open(new Set([A]));
    expect(choices.getState()).toMatchObject({ phase: "Loading", rows: [] });
    listings[0].resolve(ok(LISTED));
    await flush();
    const s = choices.getState();
    expect(s.phase).toBe("Listed");
    expect(s.rows.map((r) => [r.name, r.ticked])).toEqual([
      ["Films", true],
      ["Shows", false],
      ["Music", false],
    ]);
  });

  it("an unreachable server shows the stored choice read-only: a press does nothing", async () => {
    const { choices, listings, changes } = make();
    choices.open(new Set([A]));
    listings[0].resolve({
      kind: "failure",
      error: { kind: "Timeout", causes: [] },
    });
    await flush();
    expect(choices.getState().phase).toBe("Unavailable");
    expect(choices.getState().rows).toHaveLength(1);
    choices.select();
    expect(changes).toHaveLength(0);
    expect(choices.getState().notice).toBeNull();
  });

  it("a listing that rejects is an unreachable server", async () => {
    const { choices, listings } = make();
    choices.open(new Set([A]));
    listings[0].resolve(Promise.reject(new Error("x")) as never);
    await flush();
    expect(choices.getState().phase).toBe("Unavailable");
  });

  it("a refused session is handed back, not shown as an unreachable server only", async () => {
    const { choices, listings, onSessionLost } = make();
    choices.open(new Set([A]));
    const error = { kind: "SessionExpired", causes: [] } as const;
    listings[0].resolve({ kind: "failure", error });
    await flush();
    expect(onSessionLost).toHaveBeenCalledWith(error);
  });

  it("with no stored choice it is read-only too", async () => {
    const { choices, open } = make();
    await open(null);
    expect(choices.getState()).toMatchObject({
      phase: "Unavailable",
      rows: [],
    });
  });

  it("a visit after a listing shows that listing's rows at once, before its own answers", async () => {
    const { choices, open, listings } = make();
    await open();
    choices.close();
    expect(choices.getState().rows).toEqual([]);
    choices.open(new Set([A]));
    expect(choices.getState().phase).toBe("Listed");
    expect(choices.getState().rows).toHaveLength(3);
    expect(listings).toHaveLength(2);
  });

  it("a listing that lands after the screen closed is dropped", async () => {
    const { choices, listings } = make();
    choices.open(new Set([A]));
    choices.close();
    listings[0].resolve(ok(LISTED));
    await flush();
    expect(choices.getState().rows).toEqual([]);
  });
});

describe("Settings, Libraries: focus", () => {
  it("moves down and up, stopping at the first and the last row", async () => {
    const { choices, open } = make();
    await open();
    choices.move(true);
    expect(choices.getState().focus).toBe(0);
    for (let i = 0; i < 5; i++) choices.move(false);
    expect(choices.getState().focus).toBe(2);
  });

  it("starts on the row the last visit closed on, once the rows show", async () => {
    const { choices, open, listings } = make();
    await open();
    choices.move(false);
    choices.move(false);
    choices.close();
    choices.open(new Set([A]));
    expect(choices.getState().focus).toBe(2);
    listings[1].resolve(ok(LISTED));
    await flush();
    expect(choices.getState().focus).toBe(2);
  });

  it("a second visit places the focus on the first listing's rows without waiting for its own", async () => {
    const { choices, listings } = make();
    choices.open(new Set([A]));
    listings[0].resolve(ok(LISTED));
    await flush();
    choices.move(false);
    choices.close();
    choices.open(new Set([A]));
    expect(choices.getState().focus).toBe(1);
  });

  it("starts on the first row when the row it closed on is gone from the server's own listing", async () => {
    const { choices, open, listings } = make();
    await open(new Set([A]));
    choices.move(false);
    choices.move(false);
    choices.close();
    choices.open(new Set([A]));
    listings[1].resolve(ok([lib(A, "Films")]));
    await flush();
    expect(choices.getState().focus).toBe(0);
  });
});

describe("Settings, Libraries: changing the choice at once", () => {
  it("a Select ticks the row at once as saving and sends one change; when stored the row settles and it says Saved.", async () => {
    const { choices, open, changes } = make();
    await open();
    choices.move(false);
    choices.select();
    const s = choices.getState();
    expect(s.rows[1]).toMatchObject({ ticked: true, pending: true });
    expect(changes).toHaveLength(1);
    expect(changes[0].ticked).toEqual(new Set([A, B]));
    changes[0].settle("Saved");
    await flush();
    const done = choices.getState();
    expect(done.rows[1]).toMatchObject({ ticked: true, pending: false });
    expect(done.notice).toBe("Saved");
  });

  it("says Saved. once the choice is stored, while its libraries are still being read", async () => {
    const { choices, open, changes } = make();
    await open();
    choices.move(false);
    choices.select();
    expect(choices.getState().notice).toBeNull();
    changes[0].stored();
    expect(choices.getState().notice).toBe("Saved");
    expect(choices.getState().rows[1].pending).toBe(true);
    changes[0].settle("Saved");
    await flush();
    expect(choices.getState().notice).toBe("Saved");
  });

  it("a build that fails after Saved. says so instead", async () => {
    const { choices, open, changes } = make();
    await open();
    choices.move(false);
    choices.select();
    changes[0].stored();
    changes[0].settle("Failed");
    await flush();
    expect(choices.getState().notice).toBe("Failed");
    expect(choices.getState().rows[1]).toMatchObject({ ticked: false });
  });

  it("a later visit is not told Saved. again when the build ends", async () => {
    const { choices, open, changes } = make();
    await open();
    choices.move(false);
    choices.select();
    changes[0].stored();
    choices.close();
    await open();
    changes[0].settle("Saved");
    await flush();
    expect(choices.getState().notice).toBeNull();
  });

  it("does not say Saved. for a stored change while a later press waits to be sent", async () => {
    const { choices, open, changes } = make();
    await open();
    choices.move(false);
    choices.select();
    choices.move(false);
    choices.select();
    changes[0].stored();
    expect(choices.getState().notice).toBeNull();
  });

  it("a stored tick says Adding while it is read, an untick stays Removing, and unticking it again says Removing", async () => {
    const { choices, open, changes } = make();
    await open(new Set([A, C]));
    const lines = () => choices.getState().rows.map(rowStatusText);
    choices.move(false);
    choices.select(); // B on
    choices.move(false);
    choices.select(); // C off, waits for the next change
    expect(lines()).toEqual([null, "Saving…", "Removing…"]);
    changes[0].stored();
    expect(lines()).toEqual([null, "Adding…", "Removing…"]);
    choices.move(true);
    choices.select(); // B off again
    expect(lines()).toEqual([null, "Removing…", "Removing…"]);
    changes[0].settle("Saved");
    await flush();
    // The next change carries only unticks: the old one's "stored" says nothing about it.
    changes[0].stored();
    expect(lines()).toEqual([null, "Removing…", "Removing…"]);
  });

  it("an untick says nothing more once its choice is stored, though the rebuild runs on; a rebuild that fails ticks it again", async () => {
    const { choices, open, changes } = make();
    await open(new Set([A, B]));
    const lines = () => choices.getState().rows.map(rowStatusText);
    choices.move(false);
    choices.select(); // B off
    expect(lines()).toEqual([null, "Removing…", null]);
    changes[0].stored();
    expect(lines()).toEqual([null, null, null]);
    expect(choices.getState().rows[1]).toMatchObject({ ticked: false });
    changes[0].settle("Failed");
    await flush();
    expect(choices.getState().rows[1]).toMatchObject({ ticked: true });
  });

  it("a library still being added does not let the last stored one be unticked, so a failed add never leaves an empty choice", async () => {
    const { choices, open, changes } = make();
    await open();
    choices.move(false);
    choices.select(); // B on: out
    changes[0].stored();
    choices.move(true);
    choices.select(); // A off: refused
    expect(choices.getState().notice).toBe("LastLibrary");
    expect(choices.getState().rows[0]).toMatchObject({ ticked: true });
    changes[0].settle("Failed");
    await flush();
    expect(changes).toHaveLength(1);
  });

  it("presses made while a change is out are coalesced into one next change, the last press of a row wins", async () => {
    const { choices, open, changes } = make();
    await open();
    choices.move(false);
    choices.select(); // B on: change 1 out
    choices.move(false);
    choices.select(); // C on
    choices.select(); // C off again
    choices.select(); // C on
    choices.move(true);
    choices.select(); // B off, while its tick is still out
    expect(changes).toHaveLength(1);
    changes[0].settle("Saved");
    await flush();
    // One change at a time: the next carries C on and B off together.
    expect(changes).toHaveLength(2);
    expect(changes[1].ticked).toEqual(new Set([A, C]));
    changes[1].settle("Saved");
    await flush();
    expect(changes).toHaveLength(2);
    expect(choices.getState().rows.map((r) => [r.ticked, r.pending])).toEqual([
      [true, false],
      [false, false],
      [true, false],
    ]);
  });

  it("a press that is undone before it is sent sends nothing", async () => {
    const { choices, open, changes } = make();
    await open();
    choices.move(false);
    choices.select(); // B on: out
    choices.move(false);
    choices.select(); // C on
    choices.select(); // C off again: the store never had it
    changes[0].settle("Saved");
    await flush();
    expect(changes).toHaveLength(1);
    expect(choices.getState().rows[2]).toMatchObject({
      ticked: false,
      pending: false,
    });
  });

  it("refuses to untick the last library, with its notice, and sends nothing", async () => {
    const { choices, open, changes } = make();
    await open(new Set([A]));
    choices.select();
    expect(changes).toHaveLength(0);
    expect(choices.getState().notice).toBe("LastLibrary");
    expect(choices.getState().rows[0]).toMatchObject({
      ticked: true,
      pending: false,
    });
  });

  it("counts what is wanted, not only what is stored: both ticked, a first untick is fine, the second is refused", async () => {
    const { choices, open, changes } = make();
    await open(new Set([A, B]));
    choices.select(); // A off
    expect(changes).toHaveLength(1);
    choices.move(false);
    choices.select(); // B off would leave none
    expect(choices.getState().notice).toBe("LastLibrary");
    expect(changes).toHaveLength(1);
  });

  it("a later press clears the notice", async () => {
    const { choices, open } = make();
    await open(new Set([A]));
    choices.select();
    expect(choices.getState().notice).toBe("LastLibrary");
    choices.move(false);
    choices.select();
    expect(choices.getState().notice).toBeNull();
  });

  it("a change that failed puts its rows back as stored and says so; a later press of another row is still sent", async () => {
    const { choices, open, changes } = make();
    await open();
    choices.move(false);
    choices.select(); // B on, out
    choices.move(false);
    choices.select(); // C on, waiting
    changes[0].settle("Failed");
    await flush();
    expect(choices.getState().notice).toBe("Failed");
    expect(changes).toHaveLength(2);
    expect(changes[1].ticked).toEqual(new Set([A, C]));
    const rows = choices.getState().rows;
    expect(rows[1]).toMatchObject({ ticked: false, pending: false });
    expect(rows[2]).toMatchObject({ ticked: true, pending: true });
  });

  it("a change the server did not list says so and puts the row back", async () => {
    const { choices, open, changes } = make();
    await open();
    choices.move(false);
    choices.select();
    changes[0].settle("NotListed");
    await flush();
    expect(choices.getState().notice).toBe("NotListed");
    expect(choices.getState().rows[1]).toMatchObject({
      ticked: false,
      pending: false,
    });
  });

  it("a change that throws is a failed change", async () => {
    const failing = new LibraryChoices({
      list: () => Promise.resolve(ok(LISTED)),
      change: () => Promise.reject(new Error("x")),
      onSessionLost: jest.fn(),
    });
    failing.open(new Set([A]));
    await flush();
    failing.move(false);
    failing.select();
    await flush();
    expect(failing.getState().notice).toBe("Failed");
  });

  it("Saved does not replace a notice already showing", async () => {
    const { choices, open, changes } = make();
    await open(new Set([A]));
    choices.move(false);
    choices.select(); // B on: out
    choices.move(true);
    choices.select(); // A off, the only stored one: refused
    expect(choices.getState().notice).toBe("LastLibrary");
    changes[0].settle("Saved");
    await flush();
    expect(choices.getState().notice).toBe("LastLibrary");
  });

  it("a change still out when the screen closes finishes; the next visit shows the row as still saving", async () => {
    const { choices, open, changes } = make();
    await open();
    choices.move(false);
    choices.select();
    choices.close();
    choices.open(new Set([A]));
    expect(choices.getState().rows[1]).toMatchObject({
      ticked: true,
      pending: true,
    });
    changes[0].settle("Saved");
    await flush();
    expect(choices.getState().rows[1]).toMatchObject({
      ticked: true,
      pending: false,
    });
  });

  it("a change that failed while the screen was closed is said once on the next visit", async () => {
    const { choices, open, changes } = make();
    await open();
    choices.move(false);
    choices.select();
    choices.close();
    changes[0].settle("Failed");
    await flush();
    choices.open(new Set([A]));
    expect(choices.getState().notice).toBe("Failed");
    choices.close();
    choices.open(new Set([A]));
    expect(choices.getState().notice).toBeNull();
  });

  it("does not publish to a closed screen", async () => {
    const { choices, open, changes } = make();
    await open();
    choices.move(false);
    choices.select();
    choices.close();
    const seen = jest.fn();
    choices.subscribe(seen);
    changes[0].settle("Saved");
    await flush();
    expect(seen).not.toHaveBeenCalled();
    expect(choices.getState().rows).toEqual([]);
  });
});
