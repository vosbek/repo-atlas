/**
 * Areas ("where things live"): group files by directory, summarize what each
 * area is for from its files and exports, list its main exports, and record
 * which other areas import it.
 */

import { posix } from "node:path";
import type { Citation } from "./citations.js";
import { cite } from "./citations.js";
import type { AreaInfo, ExportInfo, FileInfo, ImportEdge } from "./model.js";

/** Top-level grouping: first path segment, or "" for root files. */
export function areaOf(relPath: string): string {
  const idx = relPath.indexOf("/");
  return idx === -1 ? "" : relPath.slice(0, idx);
}

const AREA_NAMES: Record<string, string> = {
  src: "Source",
  lib: "Library",
  scripts: "Scripts",
  tests: "Tests",
  test: "Tests",
  docs: "Docs",
  public: "Public assets",
  config: "Configuration",
  ".github": "GitHub automation",
  pages: "Pages",
  components: "Components",
  layouts: "Layouts",
  data: "Data",
  content: "Content",
  styles: "Styles",
  api: "API",
  app: "App",
};

function humanize(dir: string): string {
  if (dir === "") return "Repository root";
  const known = AREA_NAMES[dir];
  if (known) return known;
  return dir
    .replace(/[-_]+/g, " ")
    .replace(/^./, (c) => c.toUpperCase());
}

export interface AreaInput {
  files: FileInfo[];
  exportsByFile: Map<string, ExportInfo[]>;
  edges: ImportEdge[];
}

export function buildAreas(input: AreaInput): AreaInfo[] {
  const byArea = new Map<string, FileInfo[]>();
  for (const file of input.files) {
    const area = areaOf(file.path);
    const list = byArea.get(area) ?? [];
    list.push(file);
    byArea.set(area, list);
  }

  const areas: AreaInfo[] = [];
  for (const [dir, files] of byArea) {
    const languages = new Map<string, number>();
    let bytes = 0;
    let codeFileCount = 0;
    for (const f of files) {
      bytes += f.bytes;
      languages.set(f.language, (languages.get(f.language) ?? 0) + 1);
      if (f.role === "source" || f.role === "route" || f.role === "entry" || f.role === "script") codeFileCount++;
    }

    const mainExports: ExportInfo[] = [];
    for (const f of files) {
      const ex = input.exportsByFile.get(f.path) ?? [];
      mainExports.push(...ex);
    }
    // Prefer non-test, public-looking exports; keep the list short.
    const uniqueExports: ExportInfo[] = [];
    const seen = new Set<string>();
    for (const ex of mainExports) {
      if (ex.kind === "default") continue;
      const key = `${ex.name}:${ex.file}`;
      if (seen.has(key)) continue;
      seen.add(key);
      uniqueExports.push(ex);
    }
    uniqueExports.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);

    const purposeCitations: Citation[] = [];
    let purpose: string;
    const readme = files.find((f) => /^readme\.md$/i.test(posix.basename(f.path)));
    if (readme) {
      purpose = `${humanize(dir)} area, documented by ${readme.path}.`;
      purposeCitations.push(cite(readme.path, 1, "area README"));
    } else if (uniqueExports.length > 0) {
      const first = uniqueExports[0]!;
      purpose = `${humanize(dir)} area; its files export ${uniqueExports
        .slice(0, 3)
        .map((e) => e.name)
        .join(", ")}${uniqueExports.length > 3 ? ", ..." : ""}.`;
      purposeCitations.push(cite(first.file, first.line, `exports ${first.name}`));
    } else {
      const first = files[0]!;
      purpose = `${humanize(dir)} area; ${files.length} files, no public exports detected.`;
      purposeCitations.push(cite(first.path, 1, "first file in area"));
    }

    const importedByMap = new Map<string, { count: number; citations: Citation[] }>();
    for (const edge of input.edges) {
      if (edge.to === null) continue;
      const targetArea = areaOf(edge.to);
      if (targetArea !== dir) continue;
      const fromArea = areaOf(edge.from);
      if (fromArea === dir) continue;
      const slot = importedByMap.get(fromArea) ?? { count: 0, citations: [] };
      slot.count++;
      if (slot.citations.length < 5) slot.citations.push(cite(edge.from, edge.fromLine, `imports ${edge.specifier}`));
      importedByMap.set(fromArea, slot);
    }

    areas.push({
      dir,
      name: humanize(dir),
      fileCount: files.length,
      codeFileCount,
      bytes,
      languages: [...languages.entries()]
        .map(([language, count]) => ({ language: language as AreaInfo["languages"][number]["language"], count }))
        .sort((a, b) => b.count - a.count || a.language.localeCompare(b.language)),
      purpose,
      purposeCitations,
      mainExports: uniqueExports.slice(0, 40),
      importedBy: [...importedByMap.entries()]
        .map(([area, v]) => ({ area, count: v.count, citations: v.citations }))
        .sort((a, b) => b.count - a.count || a.area.localeCompare(b.area)),
    });
  }

  areas.sort((a, b) => b.fileCount - a.fileCount || a.dir.localeCompare(b.dir));
  return areas;
}
