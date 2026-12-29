import { filePortOf, findFilePort, type FileSystemModule } from "./filePort";

function fakeFs() {
  return {
    exists: jest.fn(async () => true),
    readFileAsString: jest.fn(async () => "text"),
    writeStringToFile: jest.fn(async () => 4),
    removeFile: jest.fn(async () => undefined),
  } satisfies FileSystemModule;
}

describe("filePortOf", () => {
  it("passes each operation to the module, as UTF-8 text", async () => {
    const fs = fakeFs();
    const port = filePortOf(fs);
    await expect(port.exists("/data/a")).resolves.toBe(true);
    await expect(port.read("/data/a")).resolves.toBe("text");
    await expect(port.write("/data/a", "new")).resolves.toBeUndefined();
    await port.remove("/data/a");
    expect(fs.exists).toHaveBeenCalledWith("/data/a");
    expect(fs.readFileAsString).toHaveBeenCalledWith("/data/a", "UTF-8");
    expect(fs.writeStringToFile).toHaveBeenCalledWith(
      "/data/a",
      "new",
      "UTF-8",
    );
    expect(fs.removeFile).toHaveBeenCalledWith("/data/a");
  });

  it("lists a directory with getEntries", async () => {
    const getEntries = jest.fn(async () => ["a", "b"]);
    const port = filePortOf({ ...fakeFs(), getEntries });
    await expect(port.list?.("/data")).resolves.toEqual(["a", "b"]);
    expect(getEntries).toHaveBeenCalledWith("/data");
  });

  it("lists nothing when the module has no getEntries", async () => {
    await expect(filePortOf(fakeFs()).list?.("/data")).resolves.toEqual([]);
  });
});

describe("findFilePort", () => {
  afterEach(() => {
    jest.resetModules();
    jest.dontMock("@amazon-devices/kepler-file-system");
  });

  /** `findFilePort` as loaded against the given stand-in for the package. */
  function findWith(factory: () => unknown) {
    jest.resetModules();
    jest.doMock("@amazon-devices/kepler-file-system", factory);
    return (require("./filePort") as { findFilePort: typeof findFilePort })
      .findFilePort;
  }

  it("gives a port over KeplerFileSystem", async () => {
    const fs = fakeFs();
    const port = findWith(() => ({ KeplerFileSystem: fs }))();
    await expect(port?.read("/data/a")).resolves.toBe("text");
  });

  it("is null when the package has no KeplerFileSystem", () => {
    expect(findWith(() => ({}))()).toBeNull();
  });

  it("is null when the require throws, and never throws", () => {
    const find = findWith(() => {
      throw new Error("no native part");
    });
    expect(find()).toBeNull();
  });
});
