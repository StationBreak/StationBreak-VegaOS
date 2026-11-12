module.exports = {
  preset: "react-native",
  roots: ["<rootDir>/src"],
  // Files of the engine live outside the app folder but their babel helpers come from the app's node_modules.
  modulePaths: ["<rootDir>/node_modules"],
  testRegex: "/src/.*\\.test\\.(ts|tsx)$",
  // @stationbreak/core and @stationbreak/jellyfin are read from their TypeScript source in the monorepo, as Metro does.
  moduleNameMapper: {
    "^@stationbreak/core$": "<rootDir>/../packages/core/src/index.ts",
    "^@stationbreak/core/(.*)$": "<rootDir>/../packages/core/$1",
    "^@stationbreak/jellyfin$": "<rootDir>/../packages/jellyfin/src/index.ts",
  },
};
