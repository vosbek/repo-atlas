/**
 * The JSON model the report is rendered from. It is deliberately plain data:
 * stable ids, repo-relative paths, and citations on every claim, so other
 * tools can consume it without the HTML.
 */

import type { Citation } from "./citations.js";
import type { Language } from "./language.js";

export type FileRole =
  | "entry"
  | "route"
  | "source"
  | "test"
  | "config"
  | "script"
  | "docs"
  | "style"
  | "data"
  | "asset";

export interface RoleClaim {
  role: FileRole;
  /** Why this role was chosen, in one short sentence. */
  reason: string;
  citations: Citation[];
}

export interface FileInfo {
  /** Repo-relative path with forward slashes. */
  path: string;
  language: Language;
  bytes: number;
  lines: number;
  role: FileRole;
  roleReason: string;
  roleCitations: Citation[];
  /** Nearest package directory ("" for the repo root). */
  packageDir: string;
  /** True when the file is in a test location or named like a test. */
  isTest: boolean;
  /** True when the language is parsed into the module graph. */
  graphSupported: boolean;
  /** True when the file was too large or looked binary and was only listed. */
  skippedContent: boolean;
}

export interface PackageInfo {
  /** Directory of the package, "" for the repo root. */
  dir: string;
  name: string;
  version?: string;
  /** Declared workspaces in this package.json, if any. */
  workspaces: string[];
  /** package.json fields we care about, with the line each value sits on. */
  citations: Citation[];
  fileCount: number;
}

export interface ExportInfo {
  name: string;
  kind: "function" | "class" | "const" | "type" | "interface" | "enum" | "default" | "re-export" | "namespace";
  file: string;
  line: number;
}

export type ImportKind = "static" | "dynamic" | "require" | "re-export" | "type";

export interface ImportEdge {
  from: string;
  fromLine: number;
  specifier: string;
  /** Resolved repo-relative target, or null for external/unresolved. */
  to: string | null;
  /** npm package name when the specifier is not relative. */
  external: string | null;
  kind: ImportKind;
  /** Package dir of the importer, for boundary crossing checks. */
  fromPackage: string;
  /** Package dir of the target when resolved. */
  toPackage: string | null;
}

export interface ModuleInfo {
  path: string;
  exports: ExportInfo[];
  importCount: number;
  importedByCount: number;
}

export interface AreaInfo {
  /** Directory path, "" for the repo root. */
  dir: string;
  name: string;
  fileCount: number;
  codeFileCount: number;
  bytes: number;
  languages: { language: Language; count: number }[];
  /** One-line purpose, generated from evidence (README or exports). */
  purpose: string;
  purposeCitations: Citation[];
  mainExports: ExportInfo[];
  /** Areas that import this area, with how many edges and where. */
  importedBy: { area: string; count: number; citations: Citation[] }[];
}

export type EntryKind = "bin" | "main" | "script" | "http-route" | "cli-command" | "process-entry";

export interface EntryPoint {
  kind: EntryKind;
  name: string;
  /** File the entry lives in, or the package.json for bin/main/script. */
  file: string;
  line: number;
  detail: string;
  citations: Citation[];
}

export interface DependencyHotspot {
  module: string;
  dependents: number;
  /** One citation per dependent import line (capped for display). */
  citations: Citation[];
  exports: string[];
}

export interface CycleInfo {
  /** Module paths in the cycle, sorted. */
  modules: string[];
  /** Edges that close the cycle, each citing the import line. */
  edges: { from: string; to: string; citation: Citation }[];
}

export interface UnsupportedNote {
  language: Language;
  files: number;
  /** Up to a few example paths. */
  examples: string[];
  message: string;
  citations: Citation[];
}

export interface RepoStats {
  files: number;
  bytes: number;
  byLanguage: { language: Language; files: number; bytes: number; graphSupported: boolean }[];
}

export interface RepoModel {
  schemaVersion: 1;
  tool: { name: string; version: string };
  root: string;
  name: string;
  generatedAt: string;
  stats: RepoStats;
  files: FileInfo[];
  packages: PackageInfo[];
  modules: ModuleInfo[];
  edges: ImportEdge[];
  areas: AreaInfo[];
  entryPoints: EntryPoint[];
  hotspots: {
    mostDependedOn: DependencyHotspot[];
    largestAreas: { dir: string; fileCount: number; bytes: number; citations: Citation[] }[];
    cycles: CycleInfo[];
  };
  unsupported: UnsupportedNote[];
  warnings: string[];
}

export const MODEL_SCHEMA_VERSION = 1 as const;
