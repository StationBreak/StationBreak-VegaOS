// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The three steps of a new channel: sources, how it plays, name.

import React from "react";
import { ScrollView } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { ChannelDraft } from "@stationbreak/core";
import { SetupButton, SetupField } from "../setup/SetupFrame";
import { SAVING, suggestedName } from "./channelEdit";
import { NarrowScreen } from "./NarrowScreen";
import { NewChannelScreen } from "./NewChannelScreen";
import { SourcesScreen } from "./SourcesScreen";

let mockBack: (() => boolean) | null = null;
jest.mock("../stan/openingGate", () => ({
  unlessOpening: (handler: unknown) => handler,
  addBackListener: (listener: () => boolean) => {
    mockBack = listener;
    return { remove: () => undefined };
  },
}));
jest.mock("./SourcesScreen", () => ({
  SourcesScreen: (props: { children?: React.ReactNode }) =>
    props.children ?? null,
}));
jest.mock("./NarrowScreen", () => ({ NarrowScreen: () => null }));
jest.mock("@amazon-devices/react-native-kepler", () => ({
  TVFocusGuideView: "TVFocusGuideView",
  useTVEventHandler: () => undefined,
}));
jest.mock("../setup/SetupFrame", () => ({
  CoveredContext: { Provider: "Covered" },
  SetupButton: () => null,
  SetupField: () => null,
}));

const DRAFT: ChannelDraft = {
  name: "",
  sources: [],
  leaveOut: [],
  filters: {
    genres: [],
    yearFrom: null,
    yearTo: null,
    minMinutes: null,
    maxMinutes: null,
    only: null,
    maxRating: null,
  },
  order: "shuffle",
  seriesCap: 3,
  filmCap: 1,
  kept: [],
  tier: null,
  number: 600,
  numberChosen: false,
  seed: 1n,
  adult: false,
};
const WESTERN = { kind: "genre", key: "Western", label: "Western" } as const;

describe("a new channel", () => {
  let tree: ReactTestRenderer;
  const onSave = jest.fn();
  const onBack = jest.fn();
  const LIBRARY = {
    snapshot: { items: [], series: new Map() },
    collectionNames: { ids: [], get: () => null },
  };
  const mount = (
    message: string | null = null,
    draft = DRAFT,
    copy = false,
  ) => (
    <NewChannelScreen
      draft={draft}
      copy={copy}
      keptFrom={copy ? "Synthetic built-in" : undefined}
      library={LIBRARY as never}
      preview={{ lineup: () => ({}) as never, editing: null }}
      numbers={() => [600, 601]}
      message={message}
      onSave={onSave}
      onBack={onBack}
    />
  );
  beforeEach(() => {
    jest.clearAllMocks();
    act(() => {
      tree = create(mount());
    });
  });
  afterEach(() => act(() => tree.unmount()));

  const sources = () => tree.root.findByType(SourcesScreen);
  const press = (label: string | RegExp) =>
    act(() =>
      tree.root
        .findAllByType(SetupButton)
        .find((b) =>
          typeof label === "string"
            ? b.props.label === label
            : label.test(b.props.label),
        )!
        .props.onPress(),
    );
  const back = () => act(() => void mockBack!());
  const pick = () =>
    act(() => sources().props.onChange({ sources: [WESTERN] }));
  const said = () => JSON.stringify(tree.toJSON());

  it("is headed by New channel, and a copy by its name, on each step", () => {
    const title = () =>
      tree.root.findAll((n) => (n.type as unknown) === "Text")[0].props
        .children;
    expect(title()).toBe("New channel");
    pick();
    act(() => sources().props.onDone());
    expect(title()).toBe("New channel");
    act(() => tree.unmount());
    act(() => {
      tree = create(mount(null, { ...DRAFT, name: "Oaters" }, true));
    });
    expect(title()).toBe("Oaters");
  });

  it("names the three steps as Fire", () => {
    const at = ["Sources", "How it plays", "Name and number"].map((step) =>
      said().indexOf(`"${step}"`),
    );
    expect(at[0]).toBeGreaterThan(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(at).not.toContain(-1);
  });

  it("does not leave the sources step without one", () => {
    expect(sources().props.blocked).toBe(
      "Choose at least one source to continue.",
    );
    pick();
    expect(sources().props.blocked).toBeUndefined();
    act(() => sources().props.onChange({ sources: [] }));
    // Nothing chosen: Back leaves at once.
    back();
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("says what is wrong on the step that can fix it, once (Fire problemShown)", () => {
    const wrong = "The years run backwards.";
    const filters = { ...DRAFT.filters, yearFrom: 2000, yearTo: 1990 };
    const times = () => said().split(wrong).length - 1;
    act(() => tree.unmount());
    act(() => {
      tree = create(mount(null, { ...DRAFT, filters }));
    });
    // With no source yet, only why Next waits.
    expect(times()).toBe(0);
    pick();
    expect(times()).toBe(1);
    act(() => sources().props.onDone());
    expect(times()).toBe(0);
  });

  it("does not repeat on the name step what the save already said", () => {
    const wrong = "Give the channel a name.";
    const times = () => said().split(wrong).length - 1;
    pick();
    act(() => sources().props.onDone());
    press("Next");
    act(() => tree.root.findByType(SetupField).props.onChangeText(""));
    expect(times()).toBe(1);
    act(() => tree.update(mount(wrong)));
    expect(times()).toBe(1);
  });

  it("heads a copy's kept settings with the built-in channel's name", () => {
    act(() => tree.unmount());
    act(() => {
      tree = create(
        mount(
          null,
          { ...DRAFT, sources: [WESTERN], kept: [{ kind: "filler" }] },
          true,
        ),
      );
    });
    act(() => sources().props.onDone());
    expect(said()).toContain("Kept from Synthetic built-in");
    expect(said()).toContain("Filler");
  });

  it("goes through how it plays to the name, filled from the first source, and saves", () => {
    pick();
    act(() => sources().props.onDone());
    press(/^Play order/);
    press("Next");
    expect(tree.root.findByType(SetupField).props.value).toBe("Western");
    // Fire's line under the button: what the channel will play.
    expect(said()).toContain("From Western. Rotation");
    press("Save and watch");
    expect(onSave).toHaveBeenCalledWith({
      ...DRAFT,
      name: "Western",
      sources: [WESTERN],
      order: "rotation",
    });
  });

  it("takes another number on the name step, round past the last", () => {
    pick();
    act(() => sources().props.onDone());
    press("Next");
    press("Number: 600");
    press("Number: 601");
    press("Number: 600");
    press("Save and watch");
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ number: 601, numberChosen: true }),
    );
  });

  it("goes back a step at a time, and asks before dropping what was chosen", () => {
    pick();
    act(() => sources().props.onDone());
    press("Next");
    back();
    press(/^Play order/);
    back();
    expect(sources().props.sources).toEqual([WESTERN]);
    back();
    expect(said()).toContain("Leave without saving?");
    back();
    expect(sources()).toBeDefined();
    back();
    press("Leave");
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("asks to leave under the picture, over the step it covers, until Back (Fire)", () => {
    const covered = () => tree.root.findByType("Covered" as never).props.value;
    const question = () => tree.root.findAllByType("TVFocusGuideView" as never);
    pick();
    expect(covered()).toBe(false);
    back();
    expect(
      question()[0]
        .findAllByType(SetupButton)
        .map((b) => b.props.label),
    ).toEqual(["Leave", "Keep building"]);
    expect(covered()).toBe(true);
    // The step stays drawn under it.
    expect(sources().props.sources).toEqual([WESTERN]);
    back();
    expect(question()).toHaveLength(0);
    expect(covered()).toBe(false);
    expect(onBack).not.toHaveBeenCalled();
  });

  it("says a save's answer and the problem under the heading, outside what scrolls (Fire Notices)", () => {
    const refused = "Couldn't save the channel. Try again.";
    const wrong = "The years run backwards.";
    const filters = { ...DRAFT.filters, yearFrom: 2000, yearTo: 1990 };
    act(() => tree.unmount());
    act(() => {
      tree = create(mount(refused, { ...DRAFT, filters }));
    });
    const found = (root: typeof tree.root, words: string) =>
      root.findAll(
        (n) => (n.type as unknown) === "Text" && n.props.children === words,
      ).length;
    // On the first step too, what the save said.
    expect(found(tree.root, refused)).toBe(1);
    pick();
    expect(found(tree.root, wrong)).toBe(1);
    act(() => sources().props.onDone());
    act(() => tree.update(mount("Saving…", { ...DRAFT, filters })));
    expect(found(tree.root, "Saving…")).toBe(1);
    expect(found(tree.root.findByType(ScrollView), "Saving…")).toBe(0);
  });

  it("closes the family question on Back, staying on the step", () => {
    pick();
    act(() => sources().props.onDone());
    press("Family channel: Off");
    press("Family channel: On");
    expect(said()).toContain("no longer be held to kids content");
    back();
    expect(said()).not.toContain("no longer be held to kids content");
    expect(tree.root.findAllByType(SourcesScreen)).toHaveLength(0);
    expect(said()).not.toContain("Choose at least one source");
  });

  it("opens Only include from the sources step and comes back to it", () => {
    act(() => sources().props.onNarrow());
    const narrow = tree.root.findByType(NarrowScreen);
    act(() =>
      narrow.props.onChange({ ...DRAFT.filters, yearFrom: 1980, yearTo: 1989 }),
    );
    back();
    expect(sources()).toBeDefined();
    expect(onBack).not.toHaveBeenCalled();
  });

  it("says why it was not made, and takes no Back while it is stored", () => {
    pick();
    act(() => sources().props.onDone());
    press("Next");
    act(() => tree.update(mount("No free number.")));
    expect(said()).toContain("No free number.");
    act(() => tree.update(mount(SAVING)));
    back();
    expect(tree.root.findAllByType(SetupField)).toHaveLength(1);
  });

  it("heads a copy with its name, and goes on with only the sources it keeps unseen", () => {
    const copied: ChannelDraft = {
      ...DRAFT,
      name: "Eighties (copy)",
      kept: [{ kind: "years", from: 1980, to: 1989 }],
    };
    act(() => tree.unmount());
    act(() => {
      tree = create(mount(null, copied, true));
    });
    expect(said()).toContain("Eighties (copy)");
    expect(said()).not.toContain("Choose at least one source");
    act(() => sources().props.onDone());
    expect(tree.root.findAllByType(SourcesScreen)).toHaveLength(0);
    press("Next");
    expect(tree.root.findByType(SetupField).props.value).toBe(
      "Eighties (copy)",
    );
  });

  it("suggests the first source's name, cut to a name's length, and none without a source", () => {
    expect(suggestedName(DRAFT)).toBe("");
    const long = { ...WESTERN, label: ` ${"n".repeat(200)} ` };
    expect(suggestedName({ ...DRAFT, sources: [long, WESTERN] })).toBe(
      "n".repeat(100),
    );
  });
});
