/**
 * A small, dependency-free parser for TS/JS imports and exports.
 *
 * This is not a full AST parser. It strips comments while preserving line
 * positions, then matches import/export statements and records the line of
 * the specifier so every edge can cite `file:line`. Anything it cannot see
 * (e.g. computed dynamic imports) is simply absent, never invented.
 */

import type { ExportInfo, ImportKind } from "./model.js";

export interface ParsedImport {
  specifier: string;
  line: number;
  kind: ImportKind;
}

export interface ParsedFile {
  imports: ParsedImport[];
  exports: ExportInfo[];
}

/**
 * Remove comments while keeping every newline and character offset intact,
 * so an index in the result maps to the same line as in the original.
 */
export function stripComments(text: string): string {
  const out: string[] = [];
  let i = 0;
  let state: "code" | "line" | "block" | "single" | "double" | "template" = "code";
  while (i < text.length) {
    const ch = text[i] ?? "";
    const next = text[i + 1] ?? "";
    if (state === "code") {
      if (ch === "/" && next === "/") {
        state = "line";
        out.push("  ");
        i += 2;
        continue;
      }
      if (ch === "/" && next === "*") {
        state = "block";
        out.push("  ");
        i += 2;
        continue;
      }
      if (ch === "'") state = "single";
      else if (ch === '"') state = "double";
      else if (ch === "`") state = "template";
      out.push(ch);
      i++;
      continue;
    }
    if (state === "line") {
      if (ch === "\n") {
        state = "code";
        out.push(ch);
      } else {
        out.push(" ");
      }
      i++;
      continue;
    }
    if (state === "block") {
      if (ch === "*" && next === "/") {
        state = "code";
        out.push("  ");
        i += 2;
        continue;
      }
      out.push(ch === "\n" ? "\n" : " ");
      i++;
      continue;
    }
    // Inside a string literal: keep it, honoring escapes.
    if (ch === "\\") {
      out.push(ch, next);
      i += 2;
      continue;
    }
    if (
      (state === "single" && ch === "'") ||
      (state === "double" && ch === '"') ||
      (state === "template" && ch === "`")
    ) {
      state = "code";
    }
    out.push(ch);
    i++;
  }
  return out.join("");
}

function lineIndex(text: string): (offset: number) => number {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\n") starts.push(i + 1);
  }
  return (offset: number) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if ((starts[mid] ?? 0) <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

const SPEC = String.raw`(['"])([^'"\n]+)\1`;

interface RawImport {
  specifier: string;
  index: number;
  kind: ImportKind;
}

function collectImports(code: string): RawImport[] {
  const found: RawImport[] = [];
  const patterns: { re: RegExp; kind: ImportKind }[] = [
    { re: new RegExp(String.raw`\bimport\s+(?:type\s+)?[^;\n]*?\bfrom\s*${SPEC}`, "g"), kind: "static" },
    { re: new RegExp(String.raw`\bimport\s+type\s+[^;\n]*?\bfrom\s*${SPEC}`, "g"), kind: "type" },
    { re: new RegExp(String.raw`\bimport\s*${SPEC}`, "g"), kind: "static" },
    { re: new RegExp(String.raw`\bimport\s*\(\s*${SPEC}\s*\)`, "g"), kind: "dynamic" },
    { re: new RegExp(String.raw`\brequire\s*\(\s*${SPEC}\s*\)`, "g"), kind: "require" },
    { re: new RegExp(String.raw`\bexport\s+(?:type\s+)?(?:\*(?:\s+as\s+\w+)?|\{[^}]*\})\s*from\s*${SPEC}`, "g"), kind: "re-export" },
  ];
  const seen = new Set<string>();
  for (const { re, kind } of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(code)) !== null) {
      const specifier = m[2] ?? "";
      if (specifier === "") continue;
      const key = `${kind}:${specifier}:${m.index}`;
      if (seen.has(key)) continue;
      seen.add(key);
      found.push({ specifier, index: m.index, kind });
    }
  }
  return found;
}

const EXPORT_PATTERNS: { re: RegExp; kind: ExportInfo["kind"]; nameGroup: number }[] = [
  { re: /\bexport\s+(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/g, kind: "function", nameGroup: 1 },
  { re: /\bexport\s+class\s+([A-Za-z_$][\w$]*)/g, kind: "class", nameGroup: 1 },
  { re: /\bexport\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g, kind: "const", nameGroup: 1 },
  { re: /\bexport\s+type\s+([A-Za-z_$][\w$]*)/g, kind: "type", nameGroup: 1 },
  { re: /\bexport\s+interface\s+([A-Za-z_$][\w$]*)/g, kind: "interface", nameGroup: 1 },
  { re: /\bexport\s+enum\s+([A-Za-z_$][\w$]*)/g, kind: "enum", nameGroup: 1 },
  { re: /\bexport\s+namespace\s+([A-Za-z_$][\w$]*)/g, kind: "namespace", nameGroup: 1 },
  { re: /\bexport\s+default\b/g, kind: "default", nameGroup: 0 },
];

function collectExports(code: string, file: string, at: (offset: number) => number): ExportInfo[] {
  const out: ExportInfo[] = [];
  const seen = new Set<string>();
  for (const { re, kind, nameGroup } of EXPORT_PATTERNS) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(code)) !== null) {
      const name = nameGroup === 0 ? "default" : m[nameGroup] ?? "";
      const key = `${kind}:${name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ name, kind, file, line: at(m.index) });
    }
  }
  // `export { a, b as c }` and re-exports.
  const braceRe = /\bexport\s+(?:type\s+)?\{([^}]*)\}/g;
  let bm: RegExpExecArray | null;
  while ((bm = braceRe.exec(code)) !== null) {
    const line = at(bm.index);
    for (const part of (bm[1] ?? "").split(",")) {
      const spec = part.trim();
      if (spec === "") continue;
      const alias = spec.split(/\s+as\s+/);
      const rawName = (alias[0] ?? "").trim();
      const name = (alias[1] ?? rawName).trim();
      if (name === "" || rawName === "") continue;
      const key = `re-export:${name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ name, kind: "re-export", file, line });
    }
  }
  return out.sort((a, b) => a.line - b.line || a.name.localeCompare(b.name));
}

/** Parse one TS/JS file's imports and exports, each with its line. */
export function parseTsJs(text: string, file: string): ParsedFile {
  const code = stripComments(text);
  const at = lineIndex(code);
  const imports: ParsedImport[] = collectImports(code)
    .map((r) => ({ specifier: r.specifier, line: at(r.index), kind: r.kind }))
    .sort((a, b) => a.line - b.line || a.specifier.localeCompare(b.specifier));
  const exports = collectExports(code, file, at);
  return { imports, exports };
}
