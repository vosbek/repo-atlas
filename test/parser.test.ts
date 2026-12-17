import { describe, expect, it } from "vitest";
import { parseTsJs, stripComments } from "../src/parser.js";

describe("stripComments", () => {
  it("keeps line numbers stable", () => {
    const src = [
      "// line one comment",
      "import x from './x';",
      "/* block",
      "   comment */",
      "export const y = 1; // trailing",
    ].join("\n");
    const stripped = stripComments(src);
    expect(stripped.split("\n")).toHaveLength(5);
    expect(stripped.split("\n")[1]).toContain("import x");
    expect(stripped.split("\n")[4]).toContain("export const y");
    expect(stripped).not.toContain("comment");
  });

  it("does not treat // inside strings as a comment", () => {
    const src = `const url = "https://example.com/a";\nexport const n = 1;`;
    const stripped = stripComments(src);
    expect(stripped).toContain("https://example.com/a");
    expect(stripped).toContain("export const n");
  });
});

describe("parseTsJs imports", () => {
  const file = "src/main.ts";
  const text = `import { a } from "./a";
import type { T } from "./types";
import "./side-effect";
const lazy = () => import("./lazy");
const cjs = require("./cjs");
export * from "./reexport";
export { b } from "./b";
// import { commented } from "./commented";
`;

  it("finds every import kind with its line", () => {
    const parsed = parseTsJs(text, file);
    const specs = parsed.imports.map((i) => [i.specifier, i.kind, i.line]);
    expect(specs).toContainEqual(["./a", "static", 1]);
    expect(specs).toContainEqual(["./types", "type", 2]);
    expect(specs).toContainEqual(["./side-effect", "static", 3]);
    expect(specs).toContainEqual(["./lazy", "dynamic", 4]);
    expect(specs).toContainEqual(["./cjs", "require", 5]);
    expect(specs).toContainEqual(["./reexport", "re-export", 6]);
    expect(specs).toContainEqual(["./b", "re-export", 7]);
  });

  it("never reports a commented-out import", () => {
    const parsed = parseTsJs(text, file);
    expect(parsed.imports.some((i) => i.specifier === "./commented")).toBe(false);
  });

  it("cites the exact line of each import", () => {
    const lines = text.split("\n");
    const parsed = parseTsJs(text, file);
    for (const imp of parsed.imports) {
      expect(lines[imp.line - 1]).toContain(imp.specifier);
    }
  });
});

describe("parseTsJs exports", () => {
  const text = `export function fn() {}
export class Klass {}
export const value = 1;
export type Alias = string;
export interface Shape { a: number }
export enum E { A }
export default function main() {}
export { fn as renamed };
`;

  it("finds exports with line numbers that match the source", () => {
    const parsed = parseTsJs(text, "src/x.ts");
    const lines = text.split("\n");
    for (const ex of parsed.exports) {
      expect(ex.line).toBeGreaterThanOrEqual(1);
      expect(ex.line).toBeLessThanOrEqual(lines.length);
      expect(lines[ex.line - 1]).toMatch(/export/);
    }
    const names = parsed.exports.map((e) => e.name);
    expect(names).toContain("fn");
    expect(names).toContain("Klass");
    expect(names).toContain("value");
    expect(names).toContain("Alias");
    expect(names).toContain("Shape");
    expect(names).toContain("E");
    expect(names).toContain("default");
    expect(names).toContain("renamed");
  });
});
