// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
/* eslint-env jest */

// Test helpers for the setup screens: what a viewer can see (labels, text) and where the focus starts. Synthetic values only.

import type React from "react";
import { BackHandler } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

export function mount(node: React.ReactElement): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(node);
  });
  return tree;
}

const unique = (labels: string[]) => [...new Set(labels)];

/** The labels of the buttons on screen, in order. */
export const buttons = (tree: ReactTestRenderer): string[] =>
  unique(
    tree.root
      .findAll(
        (n) =>
          n.props.role === "button" &&
          typeof n.props["aria-label"] === "string",
      )
      .map((n) => n.props["aria-label"] as string),
  );

/** The labels of the text fields on screen, in order. */
export const fields = (tree: ReactTestRenderer): string[] =>
  unique(
    tree.root
      .findAll(
        (n) =>
          n.props.placeholder !== undefined &&
          typeof n.props["aria-label"] === "string",
      )
      .map((n) => n.props["aria-label"] as string),
  );

/** The labels of what takes the focus when it is mounted (`hasTVPreferredFocus`), in order. */
export const preferred = (tree: ReactTestRenderer): string[] =>
  unique(
    tree.root
      .findAll(
        (n) =>
          n.props.hasTVPreferredFocus === true &&
          typeof n.props["aria-label"] === "string",
      )
      .map((n) => n.props["aria-label"] as string),
  );

/** The buttons and fields the remote can reach. */
export const reachable = (tree: ReactTestRenderer): string[] =>
  unique(
    tree.root
      .findAll(
        (n) =>
          typeof n.props["aria-label"] === "string" &&
          (n.props.role === "button" || n.props.placeholder !== undefined) &&
          n.props.focusable !== false,
      )
      .map((n) => n.props["aria-label"] as string),
  );

/** Everything drawn, as one string, for `toContain`. */
export const drawn = (tree: ReactTestRenderer): string =>
  JSON.stringify(tree.toJSON());

export function press(tree: ReactTestRenderer, label: string): void {
  const target = tree.root.find(
    (n) => n.props.role === "button" && n.props["aria-label"] === label,
  );
  act(() => {
    (target.props.onPress as () => void)();
  });
}

export function type(
  tree: ReactTestRenderer,
  label: string,
  text: string,
): void {
  const input = tree.root.find(
    (n) => n.props["aria-label"] === label && n.props.placeholder !== undefined,
  );
  act(() => {
    (input.props.onChangeText as (t: string) => void)(text);
  });
}

/** What a screen reader is told about a field, after its label. */
export const hintOf = (tree: ReactTestRenderer, label: string): unknown =>
  tree.root.find(
    (n) => n.props["aria-label"] === label && n.props.placeholder !== undefined,
  ).props.accessibilityHint;

/** The value in a field. */
export const valueOf = (tree: ReactTestRenderer, label: string): unknown =>
  tree.root.find(
    (n) => n.props["aria-label"] === label && n.props.placeholder !== undefined,
  ).props.value;

/**
 * Collects the Back handlers the screens register, and presses Back as the platform does: the latest first, until one takes it.
 * Returns false when none did (the platform's own Back would act). Call `restore` when done.
 */
export function captureBack() {
  const handlers: (() => boolean)[] = [];
  const spy = jest.spyOn(BackHandler, "addEventListener").mockImplementation(((
    _name: string,
    handler: () => boolean,
  ) => {
    handlers.push(handler);
    return {
      remove: () => {
        const at = handlers.indexOf(handler);
        if (at >= 0) handlers.splice(at, 1);
      },
    };
  }) as never);
  return {
    pressBack(): boolean {
      for (let i = handlers.length - 1; i >= 0; i--) {
        let taken = false;
        act(() => {
          taken = handlers[i]();
        });
        if (taken) return true;
      }
      return false;
    },
    restore: () => spy.mockRestore(),
  };
}

/** The padding round a slate screen's column (`SetupSlate`'s corner stage): the opening's safe area and Stan's column. */
export const slateRoom = (tree: ReactTestRenderer): Record<string, unknown> =>
  Object.assign(
    {},
    ...[
      tree.root
        .findAll((n) => n.props.testID === "setup-slate")[0]
        .findAll((n) => typeof n.type === "string")[1].props.style,
    ]
      .flat(Infinity)
      .filter(Boolean),
  );
