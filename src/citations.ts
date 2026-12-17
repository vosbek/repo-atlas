import { readFileSync } from "node:fs";

/**
 * A citation is the unit of trust in the report: every claim carries one or
 * more of these so a reader can open the exact file and line and check it.
 */
export interface Citation {
  /** Repo-relative path, always using forward slashes. */
  file: string;
  /** 1-based line number in that file. */
  line: number;
  /** Optional end line for a range citation. */
  endLine?: number;
  /** What this citation is evidence for. */
  note?: string;
}

export function cite(file: string, line: number, note?: string): Citation {
  return note === undefined ? { file, line } : { file, line, note };
}

export function citeRange(file: string, line: number, endLine: number, note?: string): Citation {
  return note === undefined ? { file, line, endLine } : { file, line, endLine, note };
}

/** Render a citation as the compact `file:line` form used in prose. */
export function formatCitation(c: Citation): string {
  const range = c.endLine !== undefined && c.endLine !== c.line ? `-${c.endLine}` : "";
  return `${c.file}:${c.line}${range}`;
}

/** A line of a file that has already been read and split. */
export interface SourceLines {
  file: string;
  lines: string[];
}

export function readLines(absPath: string, relFile: string): SourceLines {
  const text = readFileSync(absPath, "utf8");
  return { file: relFile, lines: text.split(/\r?\n/) };
}

/**
 * Find the 1-based line number of the first line matching `pattern`.
 * Returns null when nothing matches so callers must decide what to do,
 * rather than silently citing line 1.
 */
export function findLine(source: SourceLines, pattern: RegExp): number | null {
  for (let i = 0; i < source.lines.length; i++) {
    const line = source.lines[i] ?? "";
    if (pattern.test(line)) return i + 1;
  }
  return null;
}

/** Find every 1-based line number matching `pattern`. */
export function findAllLines(source: SourceLines, pattern: RegExp): number[] {
  const out: number[] = [];
  for (let i = 0; i < source.lines.length; i++) {
    const line = source.lines[i] ?? "";
    // Reset lastIndex in case the caller passed a global regex.
    pattern.lastIndex = 0;
    if (pattern.test(line)) out.push(i + 1);
  }
  return out;
}

/**
 * Verify that a citation actually points at a line that exists.
 * Used by the report builder to drop or flag claims whose evidence moved.
 */
export function citationIsValid(c: Citation, lineCount: number): boolean {
  if (c.line < 1) return false;
  if (c.line > lineCount) return false;
  if (c.endLine !== undefined) {
    if (c.endLine < c.line) return false;
    if (c.endLine > lineCount) return false;
  }
  return true;
}
