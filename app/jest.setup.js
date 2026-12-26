// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// A tree a test leaves mounted keeps its effects alive (Animated loops, timers, the reduce-motion promise). A late state update from it
// reaches React's scheduler after the test file is gone, where React reports the error through `window.dispatchEvent`, which is not there
// (#566). So unmount every tree a test file created, whether or not the file did (after its own afterEach hooks, which may need to arrange the unmount).
const renderer = require("react-test-renderer");
const create = renderer.create;
const trees = [];
renderer.create = (...args) => {
  const tree = create(...args);
  trees.push(tree);
  return tree;
};
afterAll(() => {
  renderer.act(() => trees.splice(0).forEach((tree) => tree.unmount()));
});

// The package has no `useTVEventHandler` outside a TV, and every setup screen calls it (Stan's doze). A file that drives keys mocks its own.
jest.mock("@amazon-devices/react-native-kepler", () => ({
  ...jest.requireActual("@amazon-devices/react-native-kepler"),
  useTVEventHandler: () => undefined,
}));
