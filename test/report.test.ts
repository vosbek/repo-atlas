import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderHtml, writeOutputs } from "../src/output.js";
import { scanRepo } from "../src/scan.js";
import { makeFixture, MONOREPO } from "./fixtures.js";
import type { Citation } from "../src/citations.js";

/** Collect every citation in the model, so the test can check each one. */
function allCitations(model: ReturnType<typeof scanRepo>): Citation[] {
  const out: Citation[] = [];
  for (const f of model.files) out.push(...f.roleCitations);
  for (const a of model.areas) out.push(...a.purposeCitations, ...a.importedBy.flatMap((x) => x.citations));
  for (const e of model.entryPoints) out.push(...e.citations);
  for (const h of model.hotspots.mostDependedOn) out.push(...h.citations);
  for (const l of model.hotspots.largestAreas) out.push(...l.citations);
  for (const c of model.hotspots.cycles) out.push(...c.edges.map((e) => e.citation));
  for (const u of model.unsupported) out.push(...u.citations);
  return out;
}

describe("report", () => {
  it("cites only real files and real lines", () => {
    const fixture = makeFixture(MONOREPO);
    try {
      const model = scanRepo(fixture.root);
      const citations = allCitations(model);
      expect(citations.length).toBeGreaterThan(10);
      for (const c of citations) {
        const abs = join(fixture.root, ...c.file.split("/"));
        expect(existsSync(abs), `cited file should exist: ${c.file}`).toBe(true);
        if (!abs.endsWith("package.json")) {
          const lines = readFileSync(abs, "utf8").split(/\r?\n/);
          expect(c.line, `line for ${c.file}`).toBeGreaterThanOrEqual(1);
          expect(c.line, `line for ${c.file}`).toBeLessThanOrEqual(lines.length);
        }
      }
    } finally {
      fixture.cleanup();
    }
  });

  it("renders a self-contained HTML page with no external references", () => {
    const fixture = makeFixture(MONOREPO);
    try {
      const model = scanRepo(fixture.root, { now: new Date("2026-01-01T00:00:00Z") });
      const html = renderHtml(model);
      expect(html).toContain("<!doctype html>");
      expect(html).toContain("fixture-mono");
      // No scripts, no http(s) resources: it must work offline.
      expect(html).not.toMatch(/<script/i);
      expect(html).not.toMatch(/src="https?:/i);
      expect(html).not.toMatch(/href="https?:/i);
      expect(html).not.toMatch(/@import\s+url\(/i);
      // It shows citations.
      expect(html).toMatch(/class="cite"/);
    } finally {
      fixture.cleanup();
    }
  });

  it("escapes repository-provided text", () => {
    const fixture = makeFixture({
      "package.json": `{\n  "name": "x",\n  "scripts": {\n    "evil": "echo <script>alert(1)</script>"\n  }\n}\n`,
      "src/evil.ts": `export const a = 1;\n`,
      "src/weird & name.ts": `export const b = 2;\n`,
    });
    try {
      const model = scanRepo(fixture.root);
      const html = renderHtml(model);
      expect(html).not.toContain("<script>alert(1)</script>");
      expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
      expect(html).toContain("weird &amp; name.ts");
    } finally {
      fixture.cleanup();
    }
  });

  it("writes both output files", () => {
    const fixture = makeFixture(MONOREPO);
    try {
      const model = scanRepo(fixture.root);
      const outDir = join(fixture.root, "..", `out-${Date.now()}`);
      const paths = writeOutputs(model, outDir);
      expect(existsSync(paths.modelPath)).toBe(true);
      expect(existsSync(paths.htmlPath)).toBe(true);
      const parsed = JSON.parse(readFileSync(paths.modelPath, "utf8"));
      expect(parsed.schemaVersion).toBe(1);
    } finally {
      fixture.cleanup();
    }
  });
});
