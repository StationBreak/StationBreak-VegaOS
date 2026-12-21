// Loads isPresetAddress from src/signin/debugPreset.ts for plain-Node scripts, so there is one address check, not two.
// It compiles the file with the repo's own `typescript` (debugPreset.ts has no imports).
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

const file = path.join(__dirname, "..", "src", "signin", "debugPreset.ts");
const { outputText } = ts.transpileModule(fs.readFileSync(file, "utf-8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
});
const mod = { exports: {} };
new Function("exports", "module", outputText)(mod.exports, mod);
module.exports = { isPresetAddress: mod.exports.isPresetAddress };
