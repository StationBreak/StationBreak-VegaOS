module.exports = {
  root: true,
  // The root app/ has its own eslint setup and install (app/.eslintrc); it needs the Vega template's packages. Anchored with
  // a slash, so spike/keystore/app is linted here (#146). The root native/ is C++ for the Vega SDK, not TypeScript.
  ignorePatterns: ["/app/", "/native/"],
  parser: "@typescript-eslint/parser",
  plugins: ["@typescript-eslint"],
  extends: ["plugin:@typescript-eslint/recommended"],
};
