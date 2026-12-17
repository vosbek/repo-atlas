import { describe, expect, it } from "vitest";
import { inferRole } from "../src/roles.js";
import { detectLanguage, isGraphSupported } from "../src/language.js";

describe("detectLanguage", () => {
  it("maps common extensions", () => {
    expect(detectLanguage("src/a.ts")).toBe("typescript");
    expect(detectLanguage("src/a.tsx")).toBe("typescript");
    expect(detectLanguage("src/a.mjs")).toBe("javascript");
    expect(detectLanguage("scripts/x.py")).toBe("python");
    expect(detectLanguage("README.md")).toBe("markdown");
    expect(detectLanguage("Makefile")).toBe("other");
    expect(detectLanguage("src/a.unknownext")).toBe("other");
  });

  it("only supports TS/JS in the graph", () => {
    expect(isGraphSupported("typescript")).toBe(true);
    expect(isGraphSupported("javascript")).toBe(true);
    expect(isGraphSupported("astro")).toBe(false);
    expect(isGraphSupported("python")).toBe(false);
  });
});

describe("inferRole", () => {
  const lines = (text: string): string[] => text.split("\n");

  it("recognizes tests by name even in source directories", () => {
    const r = inferRole({ relPath: "src/lib/util.test.ts", language: "typescript", lines: lines("import {x} from './x'") });
    expect(r.role).toBe("test");
    expect(r.isTest).toBe(true);
  });

  it("recognizes tests by directory", () => {
    const r = inferRole({ relPath: "tests/unit/foo.ts", language: "typescript", lines: lines("") });
    expect(r.role).toBe("test");
  });

  it("recognizes config files and config directories", () => {
    expect(inferRole({ relPath: "package.json", language: "json", lines: lines("{}") }).role).toBe("config");
    expect(inferRole({ relPath: "vite.config.ts", language: "typescript", lines: lines("") }).role).toBe("config");
    expect(inferRole({ relPath: ".github/workflows/ci.yml", language: "yaml", lines: lines("") }).role).toBe("config");
  });

  it("uses content to spot route handlers and process entries", () => {
    const route = inferRole({
      relPath: "src/api/health.ts",
      language: "typescript",
      lines: lines("export const GET = async () => { return Response.json({}); };"),
    });
    expect(route.role).toBe("route");
    expect(route.citations[0]!.line).toBe(1);

    const entry = inferRole({
      relPath: "src/main.ts",
      language: "typescript",
      lines: lines("const x = 1;\nconst args = process.argv.slice(2);"),
    });
    expect(entry.role).toBe("entry");
    expect(entry.citations[0]!.line).toBe(2);
  });

  it("uses a shebang to spot scripts", () => {
    const r = inferRole({ relPath: "tools/do-it", language: "javascript", lines: lines("#!/usr/bin/env node\nconsole.log(1)") });
    expect(r.role).toBe("script");
    expect(r.citations[0]!.line).toBe(1);
  });

  it("falls back to source", () => {
    const r = inferRole({ relPath: "src/lib/thing.ts", language: "typescript", lines: lines("export const a = 1;") });
    expect(r.role).toBe("source");
  });
});
