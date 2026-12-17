/**
 * Filesystem walking with the ignore rules a repository actually uses.
 *
 * The scanned repo is read-only input. Nothing here writes, executes, or
 * follows symlinks out of the tree.
 */

import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, relative, sep } from "node:path";

export interface WalkOptions {
  /** Extra directory names to skip (matched exactly). */
  skipDirs?: string[];
  /** Maximum number of files to collect; guards against huge trees. */
  maxFiles?: number;
}

export interface WalkedFile {
  /** Absolute path on disk. */
  absPath: string;
  /** Repo-relative path with forward slashes. */
  relPath: string;
  size: number;
}

const DEFAULT_SKIP_DIRS = new Set([
  ".git",
  "node_modules",
  ".next",
  ".nuxt",
  ".astro",
  "dist",
  "build",
  "out",
  "coverage",
  ".turbo",
  ".cache",
  ".venv",
  "venv",
  "__pycache__",
  ".pytest_cache",
  ".mypy_cache",
  "target",
  "vendor",
  ".idea",
  ".vscode",
  ".worktrees",
  ".tmp",
  "test-results",
  "playwright-report",
  ".playwright-mcp",
]);

const DEFAULT_MAX_FILES = 20_000;

/**
 * Read `.gitignore` at the repo root (one level only) and turn its simple
 * patterns into directory/file name matchers. We deliberately support the
 * common subset (names, globs, trailing slashes, negation) rather than
 * reimplementing full gitignore semantics.
 */
export function readGitignoreNames(root: string): { ignored: string[]; negated: string[] } {
  const path = join(root, ".gitignore");
  if (!existsSync(path)) return { ignored: [], negated: [] };
  const ignored: string[] = [];
  const negated: string[] = [];
  const lines = readFileSync(path, "utf8").split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const neg = line.startsWith("!");
    const body = (neg ? line.slice(1) : line).replace(/\/$/, "");
    if (body === "" || body.includes("**") || body.includes("/")) continue;
    if (neg) negated.push(body);
    else ignored.push(body);
  }
  return { ignored, negated };
}

function matchesName(name: string, patterns: string[]): boolean {
  for (const p of patterns) {
    if (p === name) return true;
    if (p.startsWith("*.") && name.endsWith(p.slice(1))) return true;
    if (p.endsWith("*") && name.startsWith(p.slice(0, -1))) return true;
  }
  return false;
}

/** Walk a directory tree and return every regular file worth scanning. */
export function walkRepo(root: string, options: WalkOptions = {}): WalkedFile[] {
  const skipDirs = new Set<string>(DEFAULT_SKIP_DIRS);
  for (const d of options.skipDirs ?? []) skipDirs.add(d);
  const maxFiles = options.maxFiles ?? DEFAULT_MAX_FILES;
  const { ignored, negated } = readGitignoreNames(root);
  const files: WalkedFile[] = [];

  const visit = (dir: string): void => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (files.length >= maxFiles) return;
      const abs = join(dir, entry.name);
      if (entry.isSymbolicLink()) continue; // never follow links out of the tree
      if (entry.isDirectory()) {
        if (skipDirs.has(entry.name)) continue;
        if (matchesName(entry.name, ignored) && !matchesName(entry.name, negated)) continue;
        visit(abs);
        continue;
      }
      if (!entry.isFile()) continue;
      if (matchesName(entry.name, ignored) && !matchesName(entry.name, negated)) continue;
      let size = 0;
      try {
        size = statSync(abs).size;
      } catch {
        continue;
      }
      const relPath = relative(root, abs).split(sep).join("/");
      files.push({ absPath: abs, relPath, size });
    }
  };

  visit(root);
  return files;
}
