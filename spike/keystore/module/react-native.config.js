module.exports = {
  dependency: {
    platforms: {
      kepler: {
        autolink: {
          KeystoreSpike: {
            libraryName: "libKeystoreSpike.so",
            linkDynamic: true,
            provider: "application",
            components: [],
            turbomodules: ["KeystoreSpike"],
          },
        },
      },
    },
  },
};
