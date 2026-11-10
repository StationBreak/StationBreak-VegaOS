module.exports = {
  extends: "../../.eslintrc.js",
  rules: {
    "no-restricted-imports": [
      "error",
      {
        patterns: [
          "react",
          "react-native",
          "@amazon-devices/*",
          "@stationbreak/jellyfin",
        ],
      },
    ],
  },
};
