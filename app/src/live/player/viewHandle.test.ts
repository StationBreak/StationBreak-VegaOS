import { ViewHandle } from "./viewHandle";

function rig() {
  const calls: string[] = [];
  const handle = new ViewHandle<string>(
    (p, h) => calls.push(`give ${p} ${h}`),
    (p, h) => calls.push(`take ${p} ${h}`),
  );
  return { calls, handle };
}

describe("ViewHandle", () => {
  it("ready gives nothing again to a player that already holds the view's handle", () => {
    const { calls, handle } = rig();
    handle.created("h1", "p", true);
    handle.ready("p");
    expect(calls).toEqual(["give p h1"]);
  });

  it("a handle that arrives while it is held back waits for ready, and is given once", () => {
    const { calls, handle } = rig();
    handle.created("h1", "p", true);
    handle.holdBack();
    handle.release("p");
    handle.created("h2", "p", true);
    expect(calls).toEqual(["give p h1", "take p h1"]);
    handle.ready("p");
    expect(calls).toEqual(["give p h1", "take p h1", "give p h2"]);
    handle.created("h2", "p", true);
    expect(calls).toHaveLength(3);
  });

  it("without a hold a new handle is given at once", () => {
    const { calls, handle } = rig();
    handle.created("h1", "p", true);
    handle.created("h2", "p", true);
    expect(calls).toEqual(["give p h1", "take p h1", "give p h2"]);
  });

  it("reset ends a hold: a handle that arrives after it is given at once", () => {
    const { calls, handle } = rig();
    handle.created("h1", "p", true);
    handle.holdBack();
    handle.reset();
    handle.created("h2", "p", true);
    expect(calls).toEqual(["give p h1", "take p h1", "give p h2"]);
  });
});
