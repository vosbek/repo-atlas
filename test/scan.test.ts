import { describe, expect, it } from "vitest";
import { scanRepo, ScanError } from "../src/scan.js";
import { makeFixture, MONOREPO } from "./fixtures.js";

describe("scanRepo", () => {
  it("rejects a path that is not a directory", () => {
    const fixture = makeFixture({ "a.txt": "x" });
    try {
      expect(() => scanRepo(`${fixture.root}/a.txt`)).toThrow(ScanError);
      expect(() => scanRepo(`${fixture.root}/missing`)).toThrow(ScanError);
    } finally {
      fixture.cleanup();
    }
  });

  it("models a monorepo: packages, files, modules, edges", () => {
    const fixture = makeFixture(MONOREPO);
    try {
      const model = scanRepo(fixture.root, { now: new Date("2026-01-01T00:00:00Z") });
      expect(model.name).toBe("fixture-mono");
      expect(model.packages.map((p) => p.name).sort()).toEqual(["@fixture/cli", "@fixture/core", "@fixture/ui", "fixture-mono"]);
      const root = model.packages.find((p) => p.dir === "")!;
      expect(root.workspaces.sort()).toEqual(["packages/cli", "packages/core", "packages/ui"]);
      expect(model.stats.files).toBeGreaterThan(10);
      // Every module path exists in the file list.
      const paths = new Set(model.files.map((f) => f.path));
      for (const m of model.modules) expect(paths.has(m.path)).toBe(true);
      // Edges resolve to real files.
      for (const e of model.edges) {
        if (e.to !== null) expect(paths.has(e.to) || e.to.endsWith("package.json")).toBe(true);
        expect(e.fromLine).toBeGreaterThan(0);
      }
    } finally {
      fixture.cleanup();
    }
  });

  it("respects include filters", () => {
    const fixture = makeFixture(MONOREPO);
    try {
      const all = scanRepo(fixture.root);
      const only = scanRepo(fixture.root, { include: ["packages/core"] });
      expect(only.files.length).toBeLessThan(all.files.length);
      expect(only.files.every((f) => f.path.startsWith("packages/core/"))).toBe(true);
    } finally {
      fixture.cleanup();
    }
  });

  it("attributes files to their nearest package", () => {
    const fixture = makeFixture(MONOREPO);
    try {
      const model = scanRepo(fixture.root);
      const math = model.files.find((f) => f.path === "packages/core/src/math.ts")!;
      expect(math.packageDir).toBe("packages/core");
      const readme = model.files.find((f) => f.path === "README.md")!;
      expect(readme.packageDir).toBe("");
    } finally {
      fixture.cleanup();
    }
  });

  it("is deterministic apart from the timestamp", () => {
    const fixture = makeFixture(MONOREPO);
    try {
      const a = scanRepo(fixture.root, { now: new Date("2026-01-01T00:00:00Z") });
      const b = scanRepo(fixture.root, { now: new Date("2026-01-01T00:00:00Z") });
      expect(a).toEqual(b);
    } finally {
      fixture.cleanup();
    }
  });
});
