// This file is a module (it exports nothing, but the empty export keeps `__dirname` below out of the global scope).
import { groupsFor, rowsOf, SETTINGS_LABELS } from "./live/settingsSheet";

export {};

declare const __dirname: string;
interface Dirent {
  name: string;
  isDirectory(): boolean;
}
const fs = jest.requireActual<{
  readdirSync(dir: string, o: { withFileTypes: true }): Dirent[];
  readFileSync(file: string, encoding: "utf8"): string;
}>("fs");
const path = jest.requireActual<{ join(...parts: string[]): string }>("path");

// Settings S10: Fire's "Send crash reports" row (a Privacy group, `guide_settings_crash_reports`) is shown only in a build that has a report
// endpoint and a consent step (`crashConsent.available`, Fire's `CrashReporting`). A Vega build has neither: there is no endpoint, no reporter
// and no consent flow, so the row is not built. This pins that, so the row (or a reporter) cannot arrive by accident: adding one is a change
// that needs an endpoint, a consent step and a privacy review of what it would send, and lifts this test on purpose.

describe("no crash reporting (Settings S10)", () => {
  it("the Settings sheet has no Privacy group and no crash-reports row, with or without a server", () => {
    for (const libraries of [true, false]) {
      const groups = groupsFor({ libraries });
      expect(groups.map((g) => g.flag.toLowerCase())).not.toContain("privacy");
      for (const row of rowsOf(groups)) {
        expect(SETTINGS_LABELS[row].toLowerCase()).not.toMatch(
          /crash|report|privacy|diagnos|telemetry|analytics/,
        );
      }
    }
  });

  it("the app depends on no crash or analytics reporter", () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf8"),
    ) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const names = [
      ...Object.keys(manifest.dependencies ?? {}),
      ...Object.keys(manifest.devDependencies ?? {}),
    ];
    expect(
      names.filter((n) =>
        /sentry|crashlytics|bugsnag|acra|firebase|analytics|datadog|appcenter|instabug|raygun/i.test(
          n,
        ),
      ),
    ).toEqual([]);
  });

  it("no source file imports a crash or analytics reporter", () => {
    const hits: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== "vendor" && entry.name !== "node_modules") {
            walk(full);
          }
        } else if (
          /\.(ts|tsx|js|jsx)$/.test(entry.name) &&
          !/\.test\./.test(entry.name)
        ) {
          const text = fs.readFileSync(full, "utf8");
          if (
            /(from|require\(|import)\s*["'][^"']*(sentry|crashlytics|bugsnag|acra|firebase|analytics|datadog|appcenter|instabug|raygun)[^"']*["']/i.test(
              text,
            )
          ) {
            hits.push(full);
          }
        }
      }
    };
    walk(__dirname);
    expect(hits).toEqual([]);
  });
});
