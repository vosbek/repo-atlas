/**
 * Package discovery: every package.json in the tree, plus workspace
 * boundaries so the graph can tell an internal cross-package import from a
 * same-package one.
 */

import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import type { Citation } from "./citations.js";
import { cite } from "./citations.js";
import type { PackageInfo } from "./model.js";
import type { WalkedFile } from "./walk.js";

interface RawPackageJson {
  name?: string;
  version?: string;
  workspaces?: string[] | { packages?: string[] };
  bin?: string | Record<string, string>;
  main?: string;
  module?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

export interface ParsedPackage {
  info: PackageInfo;
  raw: RawPackageJson;
  /** Lines of the package.json, for further citation lookups. */
  lines: string[];
  /** Workspace globs declared here, already expanded to package dirs. */
  workspaceDirs: string[];
}

function keyLine(lines: string[], key: string): number {
  const re = new RegExp(`"${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"\\s*:`);
  for (let i = 0; i < lines.length; i++) {
    if (re.test(lines[i] ?? "")) return i + 1;
  }
  return 1;
}

function workspaceGlobs(raw: RawPackageJson): string[] {
  if (Array.isArray(raw.workspaces)) return raw.workspaces;
  if (raw.workspaces && Array.isArray(raw.workspaces.packages)) return raw.workspaces.packages;
  return [];
}

/** Expand a workspace glob like `packages/*` against package.json locations. */
export function expandWorkspaceGlob(glob: string, packageDirs: string[]): string[] {
  const norm = glob.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/$/, "");
  if (!norm.includes("*")) {
    return packageDirs.includes(norm) ? [norm] : [];
  }
  const re = new RegExp(
    "^" + norm.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]+") + "$",
  );
  return packageDirs.filter((d) => re.test(d));
}

export function collectPackages(root: string, files: WalkedFile[]): ParsedPackage[] {
  const pkgFiles = files.filter((f) => f.relPath === "package.json" || f.relPath.endsWith("/package.json"));
  const parsed: ParsedPackage[] = [];
  const dirs = pkgFiles.map((f) => posix.dirname(f.relPath).replace(/^\.$/, ""));

  for (const file of pkgFiles) {
    const text = readFileSync(file.absPath, "utf8");
    let raw: RawPackageJson;
    try {
      raw = JSON.parse(text) as RawPackageJson;
    } catch {
      continue; // a broken package.json is not a package
    }
    const lines = text.split(/\r?\n/);
    const dir = posix.dirname(file.relPath).replace(/^\.$/, "");
    const citations: Citation[] = [];
    if (raw.name !== undefined) citations.push(cite(file.relPath, keyLine(lines, "name"), `name: ${raw.name}`));
    if (raw.version !== undefined)
      citations.push(cite(file.relPath, keyLine(lines, "version"), `version: ${raw.version}`));
    if (raw.workspaces !== undefined)
      citations.push(cite(file.relPath, keyLine(lines, "workspaces"), "workspaces"));
    if (raw.bin !== undefined) citations.push(cite(file.relPath, keyLine(lines, "bin"), "bin"));
    if (raw.main !== undefined) citations.push(cite(file.relPath, keyLine(lines, "main"), "main"));
    if (raw.scripts !== undefined)
      citations.push(cite(file.relPath, keyLine(lines, "scripts"), "scripts"));

    parsed.push({
      info: {
        dir,
        name: raw.name ?? posix.basename(dir || root),
        ...(raw.version !== undefined ? { version: raw.version } : {}),
        workspaces: workspaceGlobs(raw),
        citations,
        fileCount: 0,
      },
      raw,
      lines,
      workspaceDirs: [],
    });
  }

  // Expand workspaces now that every package dir is known.
  for (const pkg of parsed) {
    for (const glob of workspaceGlobs(pkg.raw)) {
      for (const d of expandWorkspaceGlob(glob, dirs)) {
        if (!pkg.workspaceDirs.includes(d)) pkg.workspaceDirs.push(d);
      }
    }
    pkg.info.workspaces = [...pkg.workspaceDirs];
  }

  // Attribute files to their nearest package.
  const dirSet = new Set(parsed.map((p) => p.info.dir));
  for (const file of files) {
    let dir = posix.dirname(file.relPath).replace(/^\.$/, "");
    while (true) {
      if (dirSet.has(dir)) {
        const pkg = parsed.find((p) => p.info.dir === dir);
        if (pkg) pkg.info.fileCount++;
        break;
      }
      if (dir === "") break;
      dir = posix.dirname(dir).replace(/^\.$/, "");
    }
  }

  return parsed.sort((a, b) => a.info.dir.localeCompare(b.info.dir));
}

export function workspaceNameMap(packages: ParsedPackage[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const pkg of packages) map.set(pkg.info.name, pkg.info.dir);
  return map;
}

/** Read the root package.json, if present. */
export function readRootPackage(root: string): ParsedPackage | null {
  const path = join(root, "package.json");
  try {
    const text = readFileSync(path, "utf8");
    const raw = JSON.parse(text) as RawPackageJson;
    const lines = text.split(/\r?\n/);
    return {
      info: {
        dir: "",
        name: raw.name ?? "repo",
        ...(raw.version !== undefined ? { version: raw.version } : {}),
        workspaces: workspaceGlobs(raw),
        citations: [cite("package.json", keyLine(lines, "name"), "package name")],
        fileCount: 0,
      },
      raw,
      lines,
      workspaceDirs: [],
    };
  } catch {
    return null;
  }
}
