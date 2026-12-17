/**
 * The scanner: walks a repository, reads it (never executes it), and builds
 * the RepoModel that the report and any downstream tool consume.
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, join, posix, resolve } from "node:path";
import type { Citation } from "./citations.js";
import { cite } from "./citations.js";
import { areaOf, buildAreas } from "./areas.js";
import { entriesFromPackages, entriesFromSource, isRouteDirFile, routeEntry } from "./entries.js";
import { buildGraph, findCycles } from "./graph.js";
import { detectLanguage, isCode, isGraphSupported, languageLabel, SUPPORTED_GRAPH_LANGUAGES } from "./language.js";
import type {
  DependencyHotspot,
  ExportInfo,
  FileInfo,
  ImportEdge,
  ModuleInfo,
  RepoModel,
  UnsupportedNote,
} from "./model.js";
import { MODEL_SCHEMA_VERSION } from "./model.js";
import { collectPackages, workspaceNameMap } from "./packages.js";
import { parseTsJs } from "./parser.js";
import { externalPackageName, packageDirOf, resolveRelative, resolveWorkspacePackage } from "./resolve.js";
import { inferRole } from "./roles.js";
import { walkRepo } from "./walk.js";

export const TOOL_NAME = "repo-atlas";
export const TOOL_VERSION = "0.1.0";

/** Files larger than this are listed but not read into memory. */
const MAX_READ_BYTES = 2 * 1024 * 1024;

export interface ScanOptions {
  /** Only these subdirectories (repo-relative) are walked, when given. */
  include?: string[];
  now?: Date;
}

export class ScanError extends Error {}

function looksBinary(buf: Buffer): boolean {
  const n = Math.min(buf.length, 4096);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return true;
  return false;
}

function readText(absPath: string, size: number): string | null {
  if (size > MAX_READ_BYTES) return null;
  const buf = readFileSync(absPath);
  if (looksBinary(buf)) return null;
  return buf.toString("utf8");
}

export function scanRepo(inputPath: string, options: ScanOptions = {}): RepoModel {
  const root = resolve(inputPath);
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    throw new ScanError(`Not a directory: ${inputPath}`);
  }

  const warnings: string[] = [];
  const allFiles = walkRepo(root);
  const files = options.include
    ? allFiles.filter((f) => options.include!.some((inc) => f.relPath === inc || f.relPath.startsWith(inc.replace(/\/$/, "") + "/")))
    : allFiles;

  const packages = collectPackages(root, files);
  const packageDirs = new Set(packages.map((p) => p.info.dir));
  if (packageDirs.size === 0) packageDirs.add("");
  const workspaceNames = workspaceNameMap(packages);
  const rootPkg = packages.find((p) => p.info.dir === "") ?? null;

  const fileInfos: FileInfo[] = [];
  const exportsByFile = new Map<string, ExportInfo[]>();
  const edges: ImportEdge[] = [];
  const texts = new Map<string, string>();

  for (const file of files) {
    const language = detectLanguage(file.relPath);
    const text = readText(file.absPath, file.size);
    const lines = text === null ? null : text.split(/\r?\n/);
    if (text !== null) texts.set(file.relPath, text);
    const role = inferRole({ relPath: file.relPath, language, lines });
    const graphSupported = isGraphSupported(language);

    fileInfos.push({
      path: file.relPath,
      language,
      bytes: file.size,
      lines: lines?.length ?? 0,
      role: role.role,
      roleReason: role.reason,
      roleCitations: role.citations,
      packageDir: packageDirOf(file.relPath, packageDirs),
      isTest: role.isTest,
      graphSupported,
      skippedContent: text === null,
    });

    if (graphSupported && text !== null) {
      const parsed = parseTsJs(text, file.relPath);
      exportsByFile.set(file.relPath, parsed.exports);
      const fromPackage = packageDirOf(file.relPath, packageDirs);
      for (const imp of parsed.imports) {
        let to: string | null = null;
        let external: string | null = null;
        if (imp.specifier.startsWith(".")) {
          to = resolveRelative(file.relPath, imp.specifier, root);
        } else if (imp.specifier.startsWith("/")) {
          to = null;
        } else {
          const ws = resolveWorkspacePackage(imp.specifier, workspaceNames);
          external = externalPackageName(imp.specifier);
          if (ws !== null) {
            // A workspace package import: point at its package.json as the boundary.
            to = ws === "" ? "package.json" : `${ws}/package.json`;
          }
        }
        const toPackage = to === null ? null : packageDirOf(to, packageDirs);
        edges.push({
          from: file.relPath,
          fromLine: imp.line,
          specifier: imp.specifier,
          to,
          external,
          kind: imp.kind,
          fromPackage,
          toPackage,
        });
      }
    } else if (text !== null && !graphSupported) {
      exportsByFile.set(file.relPath, []);
    }
  }

  if (files.length >= 20_000) warnings.push("File cap reached at 20000; the map covers only the first files walked.");

  // Modules: only graph-supported files with content.
  const modules: ModuleInfo[] = [];
  const graph = buildGraph(edges);
  for (const file of fileInfos) {
    if (!file.graphSupported) continue;
    const exports = exportsByFile.get(file.path) ?? [];
    const outCount = [...graph.out.get(file.path) ?? []].length;
    modules.push({
      path: file.path,
      exports,
      importCount: edges.filter((e) => e.from === file.path).length,
      importedByCount: graph.inn.get(file.path)?.size ?? 0,
    });
  }

  // Entry points: package fields/scripts, routes, CLI commands.
  const entryPoints = entriesFromPackages(packages);
  for (const file of fileInfos) {
    if (file.role === "route" && (file.language === "astro" || file.language === "svelte" || file.language === "vue")) {
      entryPoints.push(routeEntry(file.path, 1));
      continue;
    }
    if (!file.graphSupported) continue;
    const text = texts.get(file.path);
    if (text === undefined) continue;
    const lines = text.split(/\r?\n/);
    entryPoints.push(...entriesFromSource({ file: file.path, lines }, isRouteDirFile(file.path)));
    // Process entries are detected by content, not role: a CLI under scripts/
    // is also a script, but it still runs as a process.
    if (file.role !== "test" && file.role !== "config") {
      const firstProc = lines.findIndex((l) => /process\.argv|import\.meta\.main|require\.main\s*===/.test(l));
      if (firstProc !== -1) {
        entryPoints.push({
          kind: "process-entry",
          name: posix.basename(file.path),
          file: file.path,
          line: firstProc + 1,
          detail: "Reads process arguments or is the process entry",
          citations: [cite(file.path, firstProc + 1, "process entry")],
        });
      }
    }
  }

  // "Where things live"
  const areas = buildAreas({ files: fileInfos, exportsByFile, edges });

  // Hotspots
  const mostDependedOn: DependencyHotspot[] = [...graph.inn.entries()]
    .map(([module, dependents]) => {
      const citations: Citation[] = [];
      for (const dependent of [...dependents].sort()) {
        const edge = graph.edgeMap.get(dependent)?.get(module);
        if (edge) citations.push(cite(edge.from, edge.fromLine, `imports ${edge.specifier}`));
      }
      return {
        module,
        dependents: dependents.size,
        citations: citations.slice(0, 20),
        exports: (exportsByFile.get(module) ?? []).map((e) => e.name).slice(0, 12),
      };
    })
    .filter((h) => h.dependents > 0)
    .sort((a, b) => b.dependents - a.dependents || a.module.localeCompare(b.module))
    .slice(0, 25);

  const largestAreas = areas
    .slice()
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, 15)
    .map((area) => {
      const areaFiles = fileInfos.filter((f) => areaOf(f.path) === area.dir).sort((a, b) => b.bytes - a.bytes);
      return {
        dir: area.dir,
        fileCount: area.fileCount,
        bytes: area.bytes,
        citations: areaFiles.slice(0, 3).map((f) => cite(f.path, 1, `${f.bytes} bytes`)),
      };
    });

  const cycles = findCycles(graph);

  // Unsupported languages: an explicit line, never a guess. Only code
  // languages are called out here; markup, styles and data are counted in the
  // language table instead, where they are labeled "counted only".
  const unsupportedCounts = new Map<string, FileInfo[]>();
  for (const file of fileInfos) {
    if (file.graphSupported || !isCode(file.language)) continue;
    const key = file.language;
    const list = unsupportedCounts.get(key) ?? [];
    list.push(file);
    unsupportedCounts.set(key, list);
  }
  const unsupported: UnsupportedNote[] = [...unsupportedCounts.entries()]
    .map(([lang, list]) => ({
      language: lang as UnsupportedNote["language"],
      files: list.length,
      examples: list.slice(0, 5).map((f) => f.path),
      message: `${languageLabel(lang as UnsupportedNote["language"])}: ${list.length} file(s) listed and counted, but not parsed. The import graph only covers ${SUPPORTED_GRAPH_LANGUAGES.map(languageLabel).join(" and ")}.`,
      citations: list.slice(0, 3).map((f) => cite(f.path, 1, "unsupported language")),
    }))
    .sort((a, b) => b.files - a.files);

  const byLanguage = new Map<string, { files: number; bytes: number }>();
  for (const f of fileInfos) {
    const slot = byLanguage.get(f.language) ?? { files: 0, bytes: 0 };
    slot.files++;
    slot.bytes += f.bytes;
    byLanguage.set(f.language, slot);
  }

  const name = rootPkg?.info.name ?? basename(root);

  return {
    schemaVersion: MODEL_SCHEMA_VERSION,
    tool: { name: TOOL_NAME, version: TOOL_VERSION },
    root,
    name,
    generatedAt: (options.now ?? new Date()).toISOString(),
    stats: {
      files: fileInfos.length,
      bytes: fileInfos.reduce((sum, f) => sum + f.bytes, 0),
      byLanguage: [...byLanguage.entries()]
        .map(([language, v]) => ({
          language: language as RepoModel["stats"]["byLanguage"][number]["language"],
          files: v.files,
          bytes: v.bytes,
          graphSupported: isGraphSupported(language as RepoModel["stats"]["byLanguage"][number]["language"]),
        }))
        .sort((a, b) => b.files - a.files || a.language.localeCompare(b.language)),
    },
    files: fileInfos.sort((a, b) => a.path.localeCompare(b.path)),
    packages: packages.map((p) => p.info),
    modules: modules.sort((a, b) => a.path.localeCompare(b.path)),
    edges,
    areas,
    entryPoints: dedupeEntries(entryPoints),
    hotspots: { mostDependedOn, largestAreas, cycles },
    unsupported,
    warnings,
  };
}

function dedupeEntries(entries: RepoModel["entryPoints"]): RepoModel["entryPoints"] {
  const seen = new Set<string>();
  const out: RepoModel["entryPoints"] = [];
  for (const e of entries) {
    const key = `${e.kind}:${e.name}:${e.file}:${e.line}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(e);
  }
  // Most structural first: bin/main, then process entries, routes, commands, scripts.
  const order: Record<string, number> = {
    bin: 0,
    main: 1,
    "process-entry": 2,
    "http-route": 3,
    "cli-command": 4,
    script: 5,
  };
  return out.sort(
    (a, b) =>
      (order[a.kind] ?? 9) - (order[b.kind] ?? 9) ||
      a.file.localeCompare(b.file) ||
      a.line - b.line ||
      a.name.localeCompare(b.name),
  );
}

/** Repo-relative path of the first file in a directory, for citations. */
export function firstFileIn(dir: string, files: FileInfo[]): string | null {
  const match = files.find((f) => areaOf(f.path) === dir);
  return match?.path ?? null;
}

export function joinRel(...parts: string[]): string {
  return parts.filter((p) => p !== "").join("/");
}

export function absOf(root: string, relPath: string): string {
  return join(root, ...relPath.split("/"));
}
