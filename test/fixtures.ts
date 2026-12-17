/**
 * Test helpers: build throwaway fixture repositories under the OS temp dir.
 * Nothing here ever touches a real repository.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export interface Fixture {
  root: string;
  write(relPath: string, content: string): void;
  cleanup(): void;
}

export function makeFixture(files: Record<string, string> = {}): Fixture {
  const root = mkdtempSync(join(tmpdir(), "repo-atlas-test-"));
  const write = (relPath: string, content: string): void => {
    const abs = join(root, ...relPath.split("/"));
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content, "utf8");
  };
  for (const [relPath, content] of Object.entries(files)) write(relPath, content);
  return {
    root,
    write,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

/** A small but realistic monorepo fixture. */
export const MONOREPO: Record<string, string> = {
  "package.json": `{
  "name": "fixture-mono",
  "version": "1.0.0",
  "private": true,
  "workspaces": ["packages/*"],
  "scripts": {
    "build": "tsc -b",
    "test": "vitest run"
  },
  "bin": {
    "fixture": "./packages/cli/src/index.ts"
  }
}
`,
  "packages/core/package.json": `{
  "name": "@fixture/core",
  "version": "0.1.0",
  "main": "./src/index.ts"
}
`,
  "packages/core/src/index.ts": `export { add } from "./math.js";
export type { Point } from "./math.js";
`,
  "packages/core/src/math.ts": `// A tiny math module.
// Imports nothing, exports a few things.
export function add(a: number, b: number): number {
  return a + b;
}

export function subtract(a: number, b: number): number {
  return a - b;
}

export interface Point {
  x: number;
  y: number;
}
`,
  "packages/ui/package.json": `{
  "name": "@fixture/ui",
  "version": "0.1.0"
}
`,
  "packages/ui/src/button.ts": `import { add } from "@fixture/core";

export function buttonLabel(n: number): string {
  return "n=" + add(n, 1);
}
`,
  "packages/cli/package.json": `{
  "name": "@fixture/cli",
  "version": "0.1.0"
}
`,
  "packages/cli/src/index.ts": `#!/usr/bin/env node
import { buttonLabel } from "../../ui/src/button";

const args = process.argv.slice(2);
console.log(buttonLabel(args.length));
`,
  "packages/cli/src/cycle-a.ts": `import { b } from "./cycle-b";
export const a = (): number => b() + 1;
`,
  "packages/cli/src/cycle-b.ts": `import { a } from "./cycle-a";
export const b = (): number => 1;
`,
  "src/pages/api/health.ts": `export const GET = async () => {
  return Response.json({ ok: true });
};
`,
  "src/pages/index.astro": `---
const title = "Home";
---
<html><body><h1>{title}</h1></body></html>
`,
  "src/lib/util.ts": `export function noop(): void {}
`,
  "src/lib/util.test.ts": `import { noop } from "./util";
noop();
`,
  "scripts/build.py": `def main():
    print("build")

if __name__ == "__main__":
    main()
`,
  "README.md": `# Fixture monorepo

A fixture for repo-atlas tests.
`,
  "tsconfig.json": `{
  "compilerOptions": {
    "strict": true
  }
}
`,
};
