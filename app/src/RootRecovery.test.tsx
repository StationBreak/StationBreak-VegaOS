import React from "react";
import { BackHandler } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { trace } from "./debugTrace";
import { RootRecovery } from "./RootRecovery";
import { LaunchUnavailable } from "./setup/LaunchScreens";

jest.mock("./debugTrace", () => ({
  ...jest.requireActual<object>("./debugTrace"),
  trace: jest.fn(),
}));

declare const __dirname: string;
const fs = jest.requireActual<{
  readFileSync(file: string, encoding: "utf8"): string;
}>("fs");

let broken = true;
function Screen(): React.JSX.Element {
  if (broken) throw new TypeError("http://secret.example/?api_key=x");
  return <React.Fragment>fine</React.Fragment>;
}

let back: (() => boolean) | null = null;
beforeEach(() => {
  broken = true;
  back = null;
  jest.spyOn(console, "error").mockImplementation(() => {});
  jest.spyOn(BackHandler, "addEventListener").mockImplementation((_e, h) => {
    back = h as () => boolean;
    return { remove: jest.fn() } as unknown as ReturnType<
      typeof BackHandler.addEventListener
    >;
  });
});
afterEach(() => jest.restoreAllMocks());

function mount() {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <RootRecovery>
        <Screen />
      </RootRecovery>,
    );
  });
  return tree;
}
const retry = (tree: ReactTestRenderer) =>
  tree.root.find(
    (n) => n.props.testID === "root-retry" && n.props.onPress !== undefined,
  );

describe("RootRecovery", () => {
  it("shows a card with Try again focused when a screen throws, and logs the class only", () => {
    const tree = mount();
    expect(retry(tree).props.hasTVPreferredFocus).toBe(true);
    expect(trace).toHaveBeenCalledWith("app:crash", "typeerror");
    expect(JSON.stringify(tree.toJSON())).not.toContain("secret.example");
  });

  it("catches a launch screen that throws while drawing", () => {
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(
        <RootRecovery>
          <LaunchUnavailable
            // No error to word: the screen throws as it renders.
            error={undefined as never}
            onRetry={() => {}}
            onChangeServer={null}
          />
        </RootRecovery>,
      );
    });
    expect(retry(tree).props.hasTVPreferredFocus).toBe(true);
  });

  it("mounts the app afresh on Try again", () => {
    const tree = mount();
    broken = false;
    act(() => {
      retry(tree).props.onPress();
    });
    expect(tree.toJSON()).toBe("fine");
  });

  it("leaves the app on Back", () => {
    const exit = jest
      .spyOn(BackHandler, "exitApp")
      .mockImplementation(() => {});
    mount();
    expect(back?.()).toBe(true);
    expect(exit).toHaveBeenCalled();
  });

  it("is around the whole app in index.js", () => {
    expect(fs.readFileSync(`${__dirname}/../index.js`, "utf8")).toMatch(
      /<RootRecovery>\s*<FontsGate>\s*<App \/>\s*<\/FontsGate>\s*<\/RootRecovery>/,
    );
  });
});
