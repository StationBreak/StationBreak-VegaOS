module.exports = {
  preset: "react-native",
  roots: ["<rootDir>/src"],
  // A cold transform cache makes the first test in a file take ~5 s (#566).
  testTimeout: 15000,
  setupFilesAfterEnv: ["<rootDir>/jest.setup.js"],
  // Files of the engine live outside the app folder but their babel helpers come from the app's node_modules.
  modulePaths: ["<rootDir>/node_modules"],
  testRegex: "/src/.*\\.test\\.(ts|tsx)$",
  // @stationbreak/core and @stationbreak/jellyfin are read from their TypeScript source in the monorepo, as Metro does.
  moduleNameMapper: {
    // Font files are assets for Metro; Jest only needs a value to stand for them.
    "\\.ttf$": "<rootDir>/scripts/assetStub.js",
    "^@stationbreak/core$": "<rootDir>/../packages/core/src/index.ts",
    "^@stationbreak/core/(.*)$": "<rootDir>/../packages/core/$1",
    "^@stationbreak/jellyfin$": "<rootDir>/../packages/jellyfin/src/index.ts",
  },
};
