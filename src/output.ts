/**
 * Output: the JSON model and a self-contained HTML report.
 *
 * The HTML embeds its data and all styling inline, so the file works offline
 * with no network and no scripts from anywhere else. Every row that makes a
 * claim shows the citations backing it.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Citation } from "./citations.js";
import { formatCitation } from "./citations.js";
import type { AreaInfo, EntryPoint, FileInfo, RepoModel } from "./model.js";
import { languageLabel } from "./language.js";

export function esc(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function citeHtml(c: Citation): string {
  const label = formatCitation(c);
  const title = c.note ? ` title="${esc(c.note)}"` : "";
  return `<code class="cite"${title}>${esc(label)}</code>`;
}

export function citesHtml(list: Citation[], max = 6): string {
  if (list.length === 0) return `<span class="muted">no citation</span>`;
  const shown = list.slice(0, max).map(citeHtml).join(" ");
  const more = list.length > max ? ` <span class="muted">+${list.length - max} more</span>` : "";
  return shown + more;
}

function roleBadge(role: string): string {
  return `<span class="badge role-${esc(role)}">${esc(role)}</span>`;
}

function renderStats(model: RepoModel): string {
  const languages = model.stats.byLanguage
    .slice(0, 10)
    .map(
      (l) =>
        `<tr><td>${esc(languageLabel(l.language))}</td><td class="num">${l.files}</td><td class="num">${formatBytes(l.bytes)}</td><td>${
          l.graphSupported ? `<span class="badge ok">graph</span>` : `<span class="badge">counted only</span>`
        }</td></tr>`,
    )
    .join("");
  return `<div class="metrics">
    <div class="metric"><div class="metric-value">${model.stats.files}</div><div class="metric-label">files</div></div>
    <div class="metric"><div class="metric-value">${formatBytes(model.stats.bytes)}</div><div class="metric-label">on disk</div></div>
    <div class="metric"><div class="metric-value">${model.modules.length}</div><div class="metric-label">graph modules</div></div>
    <div class="metric"><div class="metric-value">${model.edges.filter((e) => e.to !== null).length}</div><div class="metric-label">resolved imports</div></div>
    <div class="metric"><div class="metric-value">${model.areas.length}</div><div class="metric-label">areas</div></div>
    <div class="metric"><div class="metric-value">${model.entryPoints.length}</div><div class="metric-label">entry points</div></div>
  </div>
  <table class="table compact">
    <thead><tr><th>Language</th><th class="num">Files</th><th class="num">Size</th><th>Depth</th></tr></thead>
    <tbody>${languages}</tbody>
  </table>`;
}

function renderTree(model: RepoModel): string {
  // Group files by their top-level area, then show the notable files per area.
  const byArea = new Map<string, FileInfo[]>();
  for (const f of model.files) {
    const area = f.path.includes("/") ? f.path.slice(0, f.path.indexOf("/")) : "";
    const list = byArea.get(area) ?? [];
    list.push(f);
    byArea.set(area, list);
  }
  const sections: string[] = [];
  for (const area of model.areas) {
    const files = byArea.get(area.dir) ?? [];
    const notable = files
      .slice()
      .sort((a, b) => roleWeight(a.role) - roleWeight(b.role) || b.bytes - a.bytes)
      .slice(0, 12);
    sections.push(`<details class="area" ${area.dir === "" || area.dir === "src" ? "open" : ""}>
      <summary><span class="area-name">${esc(area.dir === "" ? "(root files)" : area.dir + "/")}</span>
        <span class="muted">${area.fileCount} files · ${formatBytes(area.bytes)}</span></summary>
      <p>${esc(area.purpose)} ${citesHtml(area.purposeCitations, 2)}</p>
      <table class="table">
        <thead><tr><th>File</th><th>Role</th><th class="num">Lines</th><th class="num">Size</th><th>Why</th></tr></thead>
        <tbody>${notable
          .map(
            (f) => `<tr><td><code>${esc(f.path)}</code></td><td>${roleBadge(f.role)}</td><td class="num">${f.lines || "–"}</td><td class="num">${formatBytes(f.bytes)}</td><td class="muted">${esc(f.roleReason)} ${citesHtml(f.roleCitations, 1)}</td></tr>`,
          )
          .join("")}</tbody>
      </table>
      ${files.length > notable.length ? `<p class="muted">… ${files.length - notable.length} more files in this area (see the full file index below).</p>` : ""}
    </details>`);
  }
  return sections.join("\n");
}

function roleWeight(role: string): number {
  const order = ["entry", "route", "source", "script", "config", "test", "docs", "style", "data", "asset"];
  const i = order.indexOf(role);
  return i === -1 ? order.length : i;
}

function renderGraph(model: RepoModel): string {
  // An area-level graph: one node per area, edges weighted by import count.
  const areaNodes = model.areas.map((a) => a.dir);
  const counts = new Map<string, number>();
  for (const e of model.edges) {
    if (e.to === null) continue;
    const from = areaOfPath(e.from);
    const to = areaOfPath(e.to);
    if (from === to) continue;
    const key = `${from}\u0000${to}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const edges = [...counts.entries()]
    .map(([key, count]) => {
      const [from, to] = key.split("\u0000") as [string, string];
      return { from, to, count };
    })
    .sort((a, b) => b.count - a.count)
    .slice(0, 40);

  const max = Math.max(1, ...edges.map((e) => e.count));
  const rows = edges
    .map(
      (e) =>
        `<tr><td><code>${esc(e.from === "" ? "(root)" : e.from)}</code></td><td class="arrow">→</td><td><code>${esc(e.to === "" ? "(root)" : e.to)}</code></td><td class="num">${e.count}</td><td><div class="bar"><span style="width:${Math.round((e.count / max) * 100)}%"></span></div></td></tr>`,
    )
    .join("");

  const topModules = model.hotspots.mostDependedOn
    .slice(0, 12)
    .map(
      (h) =>
        `<tr><td><code>${esc(h.module)}</code></td><td class="num">${h.dependents}</td><td class="muted">${h.exports.map((x) => esc(x)).join(", ") || "–"}</td><td>${citesHtml(h.citations, 2)}</td></tr>`,
    )
    .join("");

  return `<p class="muted">Area-level import flow (top ${edges.length} edges), and the modules with the most dependents. Every count comes from import statements, each citing its line.</p>
  <table class="table">
    <thead><tr><th>From area</th><th></th><th>To area</th><th class="num">Imports</th><th></th></tr></thead>
    <tbody>${rows || `<tr><td colspan="5" class="muted">No cross-area imports resolved.</td></tr>`}</tbody>
  </table>
  <h3>Most depended-on modules</h3>
  <table class="table">
    <thead><tr><th>Module</th><th class="num">Dependents</th><th>Exports</th><th>Where they import it</th></tr></thead>
    <tbody>${topModules || `<tr><td colspan="4" class="muted">No resolved imports.</td></tr>`}</tbody>
  </table>
  <p class="muted">Area nodes: ${areaNodes.length}. Unresolved or external imports are excluded from this graph, but stay in the JSON model.</p>`;
}

function areaOfPath(p: string): string {
  const i = p.indexOf("/");
  return i === -1 ? "" : p.slice(0, i);
}

function renderWhereThingsLive(model: RepoModel): string {
  const rows = model.areas
    .map((area: AreaInfo) => {
      const exportsList = area.mainExports
        .slice(0, 6)
        .map((e) => `<code>${esc(e.name)}</code> <span class="muted">${citeHtml({ file: e.file, line: e.line })}</span>`)
        .join("<br>");
      const importedBy = area.importedBy
        .slice(0, 6)
        .map((x) => `${esc(x.area === "" ? "(root)" : x.area)} ×${x.count}`)
        .join(", ");
      return `<tr>
        <td><strong>${esc(area.name)}</strong><br><code class="muted">${esc(area.dir === "" ? "." : area.dir)}</code></td>
        <td>${esc(area.purpose)}<br>${citesHtml(area.purposeCitations, 2)}</td>
        <td>${exportsList || `<span class="muted">–</span>`}</td>
        <td>${importedBy || `<span class="muted">nothing yet</span>`}</td>
      </tr>`;
    })
    .join("");
  return `<table class="table">
    <thead><tr><th>Area</th><th>Purpose</th><th>Main exports</th><th>Imported by</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

function renderHotspots(model: RepoModel): string {
  const largest = model.hotspots.largestAreas
    .map(
      (a) =>
        `<tr><td><code>${esc(a.dir === "" ? "(root)" : a.dir)}</code></td><td class="num">${a.fileCount}</td><td class="num">${formatBytes(a.bytes)}</td><td>${citesHtml(a.citations, 2)}</td></tr>`,
    )
    .join("");
  const cycles = model.hotspots.cycles
    .slice(0, 20)
    .map(
      (c) => `<details><summary><span class="badge warn">cycle</span> ${c.modules.length} modules: ${esc(c.modules.slice(0, 3).join(", "))}${c.modules.length > 3 ? ", …" : ""}</summary>
        <ul>${c.modules.map((m) => `<li><code>${esc(m)}</code></li>`).join("")}</ul>
        <p class="muted">Closing imports: ${c.edges.slice(0, 6).map((e) => `${citeHtml(e.citation)} (${esc(e.from)} → ${esc(e.to)})`).join(", ")}</p>
      </details>`,
    )
    .join("");
  return `<h3>Largest areas</h3>
  <table class="table"><thead><tr><th>Area</th><th class="num">Files</th><th class="num">Size</th><th>Largest files</th></tr></thead><tbody>${largest}</tbody></table>
  <h3>Import cycles</h3>
  ${cycles || `<p class="muted">No import cycles found.</p>`}`;
}

function renderEntryPoints(model: RepoModel): string {
  const groups = new Map<string, EntryPoint[]>();
  for (const e of model.entryPoints) {
    const list = groups.get(e.kind) ?? [];
    list.push(e);
    groups.set(e.kind, list);
  }
  const titles: Record<string, string> = {
    bin: "Binaries (package.json bin)",
    main: "Library entry (package.json main)",
    "process-entry": "Process entries",
    "http-route": "HTTP routes and pages",
    "cli-command": "CLI commands",
    script: "npm scripts",
  };
  const order = ["bin", "main", "process-entry", "http-route", "cli-command", "script"];
  return order
    .filter((kind) => groups.has(kind))
    .map((kind) => {
      const rows = (groups.get(kind) ?? [])
        .slice(0, 120)
        .map(
          (e) =>
            `<tr><td><strong>${esc(e.name)}</strong></td><td><code>${esc(e.file)}</code></td><td class="num">${e.line}</td><td class="muted">${esc(e.detail)}</td><td>${citesHtml(e.citations, 2)}</td></tr>`,
        )
        .join("");
      const total = groups.get(kind)?.length ?? 0;
      return `<h3>${esc(titles[kind] ?? kind)} <span class="muted">(${total})</span></h3>
      <table class="table"><thead><tr><th>Name</th><th>File</th><th class="num">Line</th><th>Detail</th><th>Citation</th></tr></thead><tbody>${rows}</tbody></table>
      ${total > 120 ? `<p class="muted">Showing first 120 of ${total}.</p>` : ""}`;
    })
    .join("");
}

function renderUnsupported(model: RepoModel): string {
  if (model.unsupported.length === 0) return `<p class="muted">All files were in languages the graph covers, or were data/docs.</p>`;
  return `<ul>${model.unsupported
    .map(
      (u) =>
        `<li><strong>${esc(languageLabel(u.language))}</strong>: ${esc(u.message)}<br><span class="muted">e.g. ${u.examples.map((x) => `<code>${esc(x)}</code>`).join(", ")} ${citesHtml(u.citations, 2)}</span></li>`,
    )
    .join("")}</ul>`;
}

const BULK_ROLES = new Set(["data", "docs", "asset", "style"]);

function renderFileIndex(model: RepoModel): string {
  // The HTML index lists code-relevant files. Bulk content (data, docs,
  // assets, styles) is summarized per area instead, so a repo with thousands
  // of content files does not blow up the report; the JSON model has them all.
  const listed = model.files.filter((f) => !BULK_ROLES.has(f.role));
  const rows = listed
    .map(
      (f) =>
        `<tr><td><code>${esc(f.path)}</code></td><td>${roleBadge(f.role)}</td><td>${esc(languageLabel(f.language))}</td><td class="num">${f.lines || "–"}</td><td class="num">${formatBytes(f.bytes)}</td><td class="muted">${esc(f.roleReason)}</td></tr>`,
    )
    .join("");

  const bulk = new Map<string, FileInfo[]>();
  for (const f of model.files) {
    if (!BULK_ROLES.has(f.role)) continue;
    const key = `${areaOfPath(f.path)}\u0000${f.role}\u0000${f.language}`;
    const list = bulk.get(key) ?? [];
    list.push(f);
    bulk.set(key, list);
  }
  const bulkRows = [...bulk.entries()]
    .map(([key, list]) => {
      const [area, role, language] = key.split("\u0000") as [string, string, string];
      const first = list[0]!;
      const bytes = list.reduce((sum, f) => sum + f.bytes, 0);
      return `<tr><td><code>${esc(area === "" ? "(root)" : area)}/</code> <span class="muted">${list.length} files</span></td><td>${roleBadge(role)}</td><td>${esc(languageLabel(language as FileInfo["language"]))}</td><td class="num">${formatBytes(bytes)}</td><td>${citeHtml({ file: first.path, line: 1, note: "first of this group" })}</td></tr>`;
    })
    .join("");

  const bulkTotal = model.files.length - listed.length;
  return `<p class="muted">${listed.length} code, config, script and test files listed one by one; ${bulkTotal} content, data, style and asset files summarized by area. The JSON model lists every file.</p>
  <table class="table"><thead><tr><th>File</th><th>Role</th><th>Language</th><th class="num">Lines</th><th class="num">Size</th><th>Role evidence</th></tr></thead><tbody>${rows}</tbody></table>
  <h3>Content, data, style and asset files</h3>
  <table class="table"><thead><tr><th>Area</th><th>Role</th><th>Language</th><th class="num">Size</th><th>Example</th></tr></thead><tbody>${bulkRows || `<tr><td colspan="5" class="muted">None.</td></tr>`}</tbody></table>`;
}

function renderWarnings(model: RepoModel): string {
  if (model.warnings.length === 0) return "";
  return `<section id="warnings"><h2>Warnings</h2><ul>${model.warnings.map((w) => `<li>${esc(w)}</li>`).join("")}</ul></section>`;
}

export function renderHtml(model: RepoModel): string {
  const title = `${model.name} · repo atlas`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
:root {
  --bg: #0f1115; --panel: #161a22; --panel2: #1c222c; --text: #e6e9ef; --muted: #8b94a7;
  --accent: #6ea8fe; --ok: #3ddc97; --warn: #ffb454; --bad: #ff6b6b; --line: #2a3140;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 14px/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
header { padding: 28px 32px 12px; border-bottom: 1px solid var(--line); }
h1 { margin: 0 0 4px; font-size: 24px; letter-spacing: -0.01em; }
h2 { margin: 36px 0 12px; font-size: 18px; letter-spacing: -0.01em; }
h3 { margin: 24px 0 8px; font-size: 15px; color: #cdd4e2; }
.sub { color: var(--muted); }
nav { padding: 10px 32px; border-bottom: 1px solid var(--line); display: flex; gap: 16px; flex-wrap: wrap; }
nav a { color: var(--accent); text-decoration: none; }
nav a:hover { text-decoration: underline; }
main { padding: 8px 32px 64px; max-width: 1400px; }
.metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px; margin: 16px 0 20px; }
.metric { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 12px 14px; }
.metric-value { font-size: 22px; font-weight: 650; }
.metric-label { color: var(--muted); font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em; }
.table { width: 100%; border-collapse: collapse; background: var(--panel); border: 1px solid var(--line); border-radius: 10px; overflow: hidden; margin: 8px 0 16px; }
.table th { text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); background: var(--panel2); padding: 8px 10px; border-bottom: 1px solid var(--line); }
.table td { padding: 8px 10px; border-bottom: 1px solid var(--line); vertical-align: top; }
.table tr:last-child td { border-bottom: none; }
.table.compact td, .table.compact th { padding: 5px 8px; }
.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.muted { color: var(--muted); }
code, .cite { font: 12px ui-monospace, SFMono-Regular, Consolas, monospace; background: #0b0d12; border: 1px solid var(--line); padding: 1px 5px; border-radius: 5px; white-space: nowrap; }
.cite { color: var(--accent); }
.badge { display: inline-block; font-size: 11px; padding: 1px 7px; border-radius: 999px; border: 1px solid var(--line); color: var(--muted); background: var(--panel2); text-transform: lowercase; }
.badge.ok { color: var(--ok); border-color: #1f5a41; }
.badge.warn { color: var(--warn); border-color: #5a431f; }
.role-entry { color: var(--ok); }
.role-route { color: var(--accent); }
.role-test { color: var(--warn); }
.role-config { color: #c792ea; }
.role-script { color: #82d2ce; }
details.area { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 10px 14px; margin: 8px 0; }
details.area summary { cursor: pointer; display: flex; gap: 10px; align-items: baseline; }
details.area summary .area-name { font-weight: 650; }
details summary { cursor: pointer; }
.bar { background: var(--panel2); height: 8px; border-radius: 999px; min-width: 100px; }
.bar span { display: block; height: 8px; border-radius: 999px; background: var(--accent); }
.arrow { color: var(--muted); }
ul { padding-left: 18px; }
footer { padding: 24px 32px; color: var(--muted); border-top: 1px solid var(--line); font-size: 12px; }
@media print { body { background: white; color: black; } .table, .metric, details.area { background: white; } code { background: #f4f4f4; color: black; } }
</style>
</head>
<body>
<header>
  <h1>${esc(model.name)} · repo atlas</h1>
  <div class="sub">${esc(model.root)} · generated ${esc(model.generatedAt)} by ${esc(model.tool.name)} ${esc(model.tool.version)} · schema v${model.schemaVersion}</div>
</header>
<nav>
  <a href="#overview">Overview</a>
  <a href="#tree">File tree &amp; roles</a>
  <a href="#graph">Import graph</a>
  <a href="#live">Where things live</a>
  <a href="#hotspots">Hotspots</a>
  <a href="#entries">Entry points</a>
  <a href="#unsupported">Language coverage</a>
  <a href="#index">File index</a>
</nav>
<main>
  <section id="overview"><h2>Overview</h2>${renderStats(model)}</section>
  <section id="tree"><h2>File tree &amp; roles</h2><p class="muted">Roles are inferred from each file's name and content, not only its extension.</p>${renderTree(model)}</section>
  <section id="graph"><h2>Import graph</h2>${renderGraph(model)}</section>
  <section id="live"><h2>Where things live</h2>${renderWhereThingsLive(model)}</section>
  <section id="hotspots"><h2>Hotspots</h2>${renderHotspots(model)}</section>
  <section id="entries"><h2>Entry points</h2>${renderEntryPoints(model)}</section>
  <section id="unsupported"><h2>Language coverage</h2>${renderUnsupported(model)}</section>
  ${renderWarnings(model)}
  <section id="index"><h2>File index</h2>${renderFileIndex(model)}</section>
</main>
<footer>Generated by ${esc(model.tool.name)} ${esc(model.tool.version)}. The scanned repository was read only; none of its code was executed.</footer>
</body>
</html>
`;
}

export interface OutputPaths {
  modelPath: string;
  htmlPath: string;
}

/** Write `repo-atlas.json` and `report.html` into outDir. */
export function writeOutputs(model: RepoModel, outDir: string): OutputPaths {
  mkdirSync(outDir, { recursive: true });
  const modelPath = join(outDir, "repo-atlas.json");
  const htmlPath = join(outDir, "report.html");
  writeFileSync(modelPath, JSON.stringify(model, null, 2) + "\n", "utf8");
  writeFileSync(htmlPath, renderHtml(model), "utf8");
  return { modelPath, htmlPath };
}
