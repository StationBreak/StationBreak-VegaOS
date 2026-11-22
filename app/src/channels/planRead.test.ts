import { ChoicesWriter, type ChoicesKeeper } from "./choicesWriter";
import { choicesKey } from "./choicesStore";
import { planChoices } from "./planRead";
import type { ViewerChoices } from "./viewerChoices";

// The choices the plan starts from (#121): the run's memory only while the device has no store, else the store. Synthetic data.

const SERVER = "0123456789abcdef0123456789abcdef";
const USER = "fedcba9876543210fedcba9876543210";
const ON: ViewerChoices = [
  {
    id: "starter:example-one",
    state: "on",
    numberOverride: null,
    optInConfirmed: true,
  },
];
const STORED: ViewerChoices = [{ ...ON[0], state: "userHidden" }];

function keeperOf(scope: string | undefined): ChoicesKeeper {
  return {
    scope,
    storeMissing: () => true,
    read: () => Promise.reject(new Error("none")),
    write: () => Promise.resolve(false),
    forget: () => Promise.resolve(false),
  };
}

const store = { read: jest.fn(() => Promise.resolve(STORED)) };
beforeEach(() => store.read.mockClear());

describe("planChoices", () => {
  it("uses what the app remembers when the store is missing, and does not ask the store", async () => {
    const scope = choicesKey(SERVER, USER) as string;
    const writer = new ChoicesWriter(keeperOf(scope), true, () => undefined);
    writer.save(ON);
    await writer.settled();
    await expect(planChoices(SERVER, USER, store, () => true)).resolves.toEqual(
      ON,
    );
    expect(store.read).not.toHaveBeenCalled();
  });

  it("uses the store when the device has one, whatever is remembered: a stale entry never beats a real record", async () => {
    await expect(
      planChoices(SERVER, USER, store, () => false),
    ).resolves.toEqual(STORED);
    expect(store.read).toHaveBeenCalledTimes(1);
  });

  it("uses the store when the store is missing but nothing is remembered for the account", async () => {
    const other = "11111111111111111111111111111111";
    await expect(
      planChoices(SERVER, other, store, () => true),
    ).resolves.toEqual(STORED);
  });

  it("uses the store for an ID that is not a planner ID (no key, so nothing remembered)", async () => {
    await expect(planChoices("x", USER, store, () => true)).resolves.toEqual(
      STORED,
    );
  });
});
