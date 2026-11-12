const path = require("path");
const { getDefaultConfig, mergeConfig } = require("@react-native/metro-config");

// The app consumes @stationbreak/core and @stationbreak/jellyfin straight from its TypeScript source in the monorepo (packages/core), so the
// bundle carries the engine and there is no build step or copy in between. Metro has to be told about the folder
// (watchFolders) and how to find the package name (extraNodeModules). The app is not an npm workspace, so nothing
// links it into node_modules.
const core = path.resolve(__dirname, "../packages/core");
const jellyfin = path.resolve(__dirname, "../packages/jellyfin");

/**
 * Metro configuration
 * https://facebook.github.io/metro/docs/configuration
 *
 * @type {import('metro-config').MetroConfig}
 */
const config = {
  watchFolders: [core, jellyfin],
  resolver: {
    extraNodeModules: {
      "@stationbreak/core": core,
      "@stationbreak/jellyfin": jellyfin,
    },
    // The engine's files sit outside the app folder; babel helpers and the like still resolve from the app.
    nodeModulesPaths: [path.resolve(__dirname, "node_modules")],
  },
};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);
