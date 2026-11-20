module.exports = {
  root: true,
  // app/ has its own eslint setup and install (app/.eslintrc); it needs the Vega template's packages.
  // native/ is C++ for the Vega SDK (native/keystore), not TypeScript.
  ignorePatterns: ["app/", "native/"],
  parser: "@typescript-eslint/parser",
  plugins: ["@typescript-eslint"],
  extends: ["plugin:@typescript-eslint/recommended"],
};
