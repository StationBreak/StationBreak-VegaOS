module.exports = {
  dependency: {
    platforms: {
      kepler: {
        autolink: {
          StationBreakKeystore: {
            libraryName: "libStationBreakKeystore.so",
            linkDynamic: true,
            provider: "application",
            components: [],
            turbomodules: ["StationBreakKeystore"],
          },
        },
      },
    },
  },
};
