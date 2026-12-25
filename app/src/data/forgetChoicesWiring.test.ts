import { readFileSync } from "fs";
import { join } from "path";

// Scanned as text, like channels/planReadWiring.test.ts: the constructor argument is optional, so nothing else fails if App.tsx
// stops handing it in.
it("App hands the lineup source the removal of the old v1 choices", () => {
  const app = readFileSync(join(__dirname, "..", "App.tsx"), "utf8");
  expect(app).toMatch(
    /collections,\s*\(server, user\) => CHOICES_STORE\.forget\(server, user\),\s*deviceRepairs\(\),\s*\)/,
  );
});
