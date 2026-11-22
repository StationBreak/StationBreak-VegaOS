import { readFileSync } from "fs";
import { join } from "path";

// App.tsx's plan read goes through planChoices with the device's own guard (#121): a plain store read there would lose the
// run's remembered choices on a store-less device, and an unguarded memory read could beat a real record. Scanned as text
// (the App's mount needs the whole platform); the behaviour itself is in planRead.test.ts.
describe("the plan's read of the viewer's choices", () => {
  const app = readFileSync(join(__dirname, "..", "App.tsx"), "utf8");

  it("goes through planChoices, guarded by hasDeviceStore", () => {
    expect(app).toMatch(/planChoices\(\s*server,\s*user,\s*CHOICES_STORE/);
    expect(app).toMatch(/\(\)\s*=>\s*!hasDeviceStore\(\)/);
  });

  it("does not read the memory itself, and does not read the store directly for the plan", () => {
    expect(app).not.toContain("rememberedByScope");
    const plan = app.slice(app.indexOf("readForPlan("));
    expect(plan.slice(0, 300)).not.toContain("CHOICES_STORE.read(");
  });
});
