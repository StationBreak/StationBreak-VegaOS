// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The panel's logo hook: held ones at once, others when they arrive. Synthetic logos.

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { itemId, type ItemLogo } from "@stationbreak/core";
import type { GuideLogos, LogoPicture } from "./guideLogos";
import { useLogo } from "./useLogo";

const logo = (n: number): ItemLogo => ({
  owner: itemId(String(n).repeat(32)),
  tag: `tag${n}`,
});
const picture = (n: number): LogoPicture => ({
  uri: `data:image/png;base64,${n}`,
  width: 100,
  height: 50,
});

let tree: ReactTestRenderer;
let shown: LogoPicture | null = null;
function Probe(props: { logo: ItemLogo | null; logos?: GuideLogos }) {
  shown = useLogo(props.logo, props.logos);
  return null;
}
afterEach(() => act(() => tree.unmount()));

/** A store whose loads are answered by hand, in the order asked. */
function store(held: ReadonlyMap<string, LogoPicture> = new Map()) {
  const answers: ((p: LogoPicture | null) => void)[] = [];
  const logos = {
    cached: (l: ItemLogo) => held.get(l.tag) ?? null,
    load: jest.fn(
      () => new Promise<LogoPicture | null>((done) => answers.push(done)),
    ),
  };
  return { logos, answers };
}

it("gives a held logo on the first render, and asks for nothing", () => {
  const { logos } = store(new Map([["tag1", picture(1)]]));
  act(() => {
    tree = create(<Probe logo={logo(1)} logos={logos} />);
  });
  expect(shown).toEqual(picture(1));
  expect(logos.load).not.toHaveBeenCalled();
});

it("shows one that had to be asked for once it arrives, never under another programme", async () => {
  const { logos, answers } = store();
  act(() => {
    tree = create(<Probe logo={logo(1)} logos={logos} />);
  });
  expect(shown).toBeNull();
  await act(async () => answers[0](picture(1)));
  expect(shown).toEqual(picture(1));
  act(() => tree.update(<Probe logo={logo(2)} logos={logos} />));
  expect(shown).toBeNull();
});

it("drops an answer for a programme left before it came", async () => {
  const { logos, answers } = store();
  act(() => {
    tree = create(<Probe logo={logo(1)} logos={logos} />);
  });
  act(() => tree.update(<Probe logo={logo(2)} logos={logos} />));
  await act(async () => answers[1](picture(2)));
  await act(async () => answers[0](picture(1)));
  expect(shown).toEqual(picture(2));
});

it("is null without a logo or a store", () => {
  act(() => {
    tree = create(<Probe logo={null} logos={store().logos} />);
  });
  expect(shown).toBeNull();
  act(() => tree.update(<Probe logo={logo(1)} />));
  expect(shown).toBeNull();
});
