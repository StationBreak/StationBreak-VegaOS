module.exports = {
  preset: "react-native",
  roots: ["<rootDir>/src"],
  // Files of the engine live outside the app folder but their babel helpers come from the app's node_modules.
  modulePaths: ["<rootDir>/node_modules"],
  testRegex: "/src/.*\\.test\\.(ts|tsx)$",
  // @stationbreak/core is read from its TypeScript source in the monorepo, as Metro does.
  moduleNameMapper: {
    "^@stationbreak/core/(.*)$": "<rootDir>/../packages/core/$1",
  },
};
