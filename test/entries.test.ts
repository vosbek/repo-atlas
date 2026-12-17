import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { astroRoutePath, entriesFromPackages, entriesFromSource, isRouteDirFile } from "../src/entries.js";
import { scanRepo } from "../src/scan.js";
import { makeFixture } from "./fixtures.js";

describe("astroRoutePath", () => {
  it("maps pages to URL routes", () => {
    expect(astroRoutePath("src/pages/index.astro")).toBe("/");
    expect(astroRoutePath("src/pages/about.astro")).toBe("/about");
    expect(astroRoutePath("src/pages/tools/index.astro")).toBe("/tools");
    expect(astroRoutePath("src/pages/news/[slug].astro")).toBe("/news/:slug");
    expect(astroRoutePath("src/pages/feed/[...page].astro")).toBe("/feed/*page");
    expect(astroRoutePath("src/pages/a/[id]/[...rest].astro")).toBe("/a/:id/*rest");
    expect(astroRoutePath("src/lib/x.astro")).toBeNull();
    expect(astroRoutePath("src/pages/x.ts")).toBeNull();
  });
});

describe("entriesFromSource", () => {
  const lines = [
    `import { x } from "./x";`,
    `export const GET = async () => Response.json({});`,
    `export const POST = async () => Response.json({});`,
    `router.get("/users/:id", handler);`,
    `program.command("build");`,
  ];

  it("finds HTTP handlers, router calls and CLI commands with their lines", () => {
    const entries = entriesFromSource({ file: "src/api/x.ts", lines }, true);
    const got = entries.map((e) => `${e.kind}:${e.name}:${e.line}`);
    expect(got).toContain("http-route:GET:2");
    expect(got).toContain("http-route:POST:3");
    expect(got).toContain("http-route:GET /users/:id:4");
    expect(got).toContain("cli-command:build:5");
  });

  it("does not invent routes from helper functions with no handler", () => {
    const entries = entriesFromSource({ file: "src/lib/x.ts", lines: [`export function parse(input: string) { return input; }`] }, false);
    expect(entries).toHaveLength(0);
  });
});

describe("entriesFromPackages", () => {
  it("resolves bin/main paths against the package directory", () => {
    const fixture = makeFixture({
      "packages/cli/package.json": `{\n  "name": "@x/cli",\n  "bin": { "x": "./src/index.ts" },\n  "main": "./src/lib.ts",\n  "scripts": { "go": "node ./src/index.ts" }\n}\n`,
      "packages/cli/src/index.ts": "#!/usr/bin/env node\n",
      "packages/cli/src/lib.ts": "export const lib = 1;\n",
    });
    try {
      const model = scanRepo(fixture.root);
      const bin = model.entryPoints.find((e) => e.kind === "bin")!;
      expect(bin.citations[1]!.file).toBe("packages/cli/src/index.ts");
      const main = model.entryPoints.find((e) => e.kind === "main")!;
      expect(main.citations[1]!.file).toBe("packages/cli/src/lib.ts");
      const script = model.entryPoints.find((e) => e.kind === "script")!;
      // The script citation sits on the script's own line, not the "scripts" key.
      const lines = readFileSync(`${fixture.root}/packages/cli/package.json`, "utf8").split("\n");
      expect(lines[script.line - 1]).toContain(`"go"`);
    } finally {
      fixture.cleanup();
    }
  });
});

describe("process entries by content", () => {
  it("lists a script that reads process.argv even when its role is script", () => {
    const fixture = makeFixture({
      "package.json": `{ "name": "p" }\n`,
      "scripts/tool.ts": `const [, , command] = process.argv;\nconsole.log(command);\n`,
    });
    try {
      const model = scanRepo(fixture.root);
      const file = model.files.find((f) => f.path === "scripts/tool.ts")!;
      expect(file.role).toBe("script");
      const proc = model.entryPoints.find((e) => e.kind === "process-entry")!;
      expect(proc.file).toBe("scripts/tool.ts");
      expect(proc.line).toBe(1);
    } finally {
      fixture.cleanup();
    }
  });
});

describe("isRouteDirFile", () => {
  it("recognizes route directories", () => {
    expect(isRouteDirFile("src/pages/api/x.ts")).toBe(true);
    expect(isRouteDirFile("app/routes/home.tsx")).toBe(true);
    expect(isRouteDirFile("src/lib/store.ts")).toBe(false);
  });
});
