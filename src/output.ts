/**
 * Output: the JSON model and a self-contained HTML report.
 *
 * The HTML is designed as a printed survey sheet: drafting-paper grid, a
 * ledger voice for the data, pen-blue citations, and a plotted import flow
 * as its one signature element. It embeds its data and all styling inline,
 * so the file works offline with no network and no scripts.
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

/** Thousands separators without depending on the machine locale. */
export function num(n: number): string {
  return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function citeHtml(c: Citation): string {
  const label = formatCitation(c);
  const title = c.note ? ` title="${esc(c.note)}"` : "";
  return `<code class="cite"${title}>${esc(label)}</code>`;
}

export function citesHtml(list: Citation[], max = 6): string {
  if (list.length === 0) return `<span class="muted">no citation</span>`;
  const shown = list.slice(0, max).map(citeHtml).join(" ");
  const more = list.length > max ? ` <span class="muted">+${list.length - max}</span>` : "";
  return shown + more;
}

function areaLabel(dir: string): string {
  return dir === "" ? "(root)" : dir;
}

function areaOfPath(p: string): string {
  const i = p.indexOf("/");
  return i === -1 ? "" : p.slice(0, i);
}

/** A role marker: a square whose fill groups the roles, plus the role word. */
function roleMark(role: string): string {
  return `<span class="role role-${esc(role)}">${esc(role)}</span>`;
}

interface SectionItem {
  n: number;
  id: string;
  title: string;
  count: string;
}

function sectionHead(item: SectionItem): string {
  const nn = String(item.n).padStart(2, "0");
  return `<div class="sec-head"><span class="sec-num">§${nn}</span><h2>${esc(item.title)}</h2><a class="up" href="#top">index ↑</a></div>`;
}

function countDot(kind: "graph" | "counted"): string {
  return kind === "graph"
    ? `<span class="mark pen">graph</span>`
    : `<span class="mark mute">counted only</span>`;
}

function renderStats(model: RepoModel): string {
  const resolved = model.edges.filter((e) => e.to !== null).length;
  const metrics: [string, string][] = [
    [num(model.stats.files), "files"],
    [formatBytes(model.stats.bytes), "on disk"],
    [num(model.areas.length), "areas"],
    [num(model.modules.length), "graph modules"],
    [num(resolved), "resolved imports"],
    [num(model.entryPoints.length), "entry points"],
  ];
  const languages = model.stats.byLanguage
    .slice(0, 10)
    .map(
      (l) =>
        `<tr><td>${esc(languageLabel(l.language))}</td><td class="num">${num(l.files)}</td><td class="num">${formatBytes(l.bytes)}</td><td>${countDot(l.graphSupported ? "graph" : "counted")}</td></tr>`,
    )
    .join("");
  return `<div class="metrics">${metrics
    .map(
      ([value, label]) =>
        `<div class="metric"><div class="metric-value">${value}</div><div class="metric-label">${label}</div></div>`,
    )
    .join("")}</div>
  <h3>Languages</h3>
  <table class="table ledger">
    <thead><tr><th>Language</th><th class="num">Files</th><th class="num">Size</th><th>Depth</th></tr></thead>
    <tbody>${languages}</tbody>
  </table>`;
}

function renderTree(model: RepoModel): string {
  const byArea = new Map<string, FileInfo[]>();
  for (const f of model.files) {
    const area = areaOfPath(f.path);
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
    const langs = area.languages
      .slice(0, 2)
      .map((l) => languageLabel(l.language))
      .join(" · ");
    sections.push(`<details class="area" ${area.dir === "" || area.dir === "src" ? "open" : ""}>
      <summary><span class="area-name">${esc(area.dir === "" ? "(root files)" : area.dir + "/")}</span>
        <span class="area-meta">${num(area.fileCount)} files · ${formatBytes(area.bytes)}${langs ? ` · ${esc(langs)}` : ""}</span></summary>
      <p class="area-purpose">${esc(area.purpose)} ${citesHtml(area.purposeCitations, 2)}</p>
      <table class="table ledger">
        <thead><tr><th>File</th><th>Role</th><th class="num">Lines</th><th class="num">Size</th><th>Evidence</th></tr></thead>
        <tbody>${notable
          .map(
            (f) => `<tr><td><code class="path">${esc(f.path)}</code></td><td>${roleMark(f.role)}</td><td class="num">${f.lines || "–"}</td><td class="num">${formatBytes(f.bytes)}</td><td class="muted">${esc(f.roleReason)} ${citesHtml(f.roleCitations, 1)}</td></tr>`,
          )
          .join("")}</tbody>
      </table>
      ${files.length > notable.length ? `<p class="muted">… ${num(files.length - notable.length)} more files in this area; see the file index.</p>` : ""}
    </details>`);
  }
  return sections.join("\n");
}

function roleWeight(role: string): number {
  const order = ["entry", "route", "source", "script", "config", "test", "docs", "style", "data", "asset"];
  const i = order.indexOf(role);
  return i === -1 ? order.length : i;
}

interface FlowEdge {
  from: string;
  to: string;
  count: number;
  citation: Citation;
}

/**
 * The signature element: a plotted flow between areas. Importing areas sit on
 * the left, imported areas on the right, and each track is one area pair whose
 * weight is its import count.
 */
function renderFlowSvg(edges: FlowEdge[]): string {
  if (edges.length === 0) {
    return `<p class="empty">No imports cross area boundaries in this repository.</p>`;
  }
  const leftTotals = new Map<string, number>();
  const rightTotals = new Map<string, number>();
  for (const e of edges) {
    leftTotals.set(e.from, (leftTotals.get(e.from) ?? 0) + e.count);
    rightTotals.set(e.to, (rightTotals.get(e.to) ?? 0) + e.count);
  }
  const byWeight = (a: [string, number], b: [string, number]): number =>
    b[1] - a[1] || a[0].localeCompare(b[0]);
  const left = [...leftTotals.entries()].sort(byWeight);
  const right = [...rightTotals.entries()].sort(byWeight);

  const top = 34;
  const rowH = 30;
  const height = Math.max(left.length, right.length) * rowH + top + 6;
  const leftY = new Map(left.map(([name], i) => [name, top + i * rowH]));
  const rightY = new Map(right.map(([name], i) => [name, top + i * rowH]));
  const maxCount = Math.max(...edges.map((e) => e.count));
  const xL = 190;
  const xR = 580;
  const width = 760;

  const tracks = edges
    .map((e) => {
      const y1 = (leftY.get(e.from) ?? top) + 0.5;
      const y2 = (rightY.get(e.to) ?? top) + 0.5;
      const w = 1 + Math.log2(e.count + 1) * 1.4;
      const o = 0.2 + 0.65 * (e.count / maxCount);
      const d = `M${xL} ${y1} C ${xL + 110} ${y1}, ${xR - 110} ${y2}, ${xR} ${y2}`;
      return `<path class="track" d="${d}" stroke-width="${w.toFixed(2)}" style="opacity:${o.toFixed(2)}"><title>${esc(areaLabel(e.from))} imports ${esc(areaLabel(e.to))}: ${e.count}</title></path>`;
    })
    .join("");

  const node = (name: string, total: number, x: number, y: number, side: "left" | "right"): string => {
    const r = 3 + Math.min(5, Math.sqrt(total) / 2);
    const anchor = side === "left" ? "end" : "start";
    const tx = side === "left" ? x - 12 : x + 12;
    return `<circle cx="${x}" cy="${y + 0.5}" r="${r.toFixed(1)}"></circle>
      <text x="${tx}" y="${y + 4}" text-anchor="${anchor}">${esc(areaLabel(name))} <tspan class="count">${total}</tspan></text>`;
  };

  const leftNodes = left.map(([name, total]) => node(name, total, xL, leftY.get(name) ?? top, "left")).join("");
  const rightNodes = right.map(([name, total]) => node(name, total, xR, rightY.get(name) ?? top, "right")).join("");

  return `<figure class="flow-figure">
    <svg class="flow" viewBox="0 0 ${width} ${height}" role="img" aria-label="Import flow between areas">
      <text class="col-label" x="${xL}" y="12" text-anchor="end">importing area</text>
      <text class="col-label" x="${xR}" y="12" text-anchor="start">imported area</text>
      ${tracks}
      ${leftNodes}
      ${rightNodes}
    </svg>
    <figcaption>Track weight and station size scale with import count. Hover a track for its exact count; numbers after each area are its total.</figcaption>
  </figure>`;
}

function renderGraph(model: RepoModel): string {
  const pairs = new Map<string, FlowEdge>();
  for (const e of model.edges) {
    if (e.to === null) continue;
    const from = areaOfPath(e.from);
    const to = areaOfPath(e.to);
    if (from === to) continue;
    const key = `${from}\u0000${to}`;
    const existing = pairs.get(key);
    if (existing) existing.count++;
    else pairs.set(key, { from, to, count: 1, citation: { file: e.from, line: e.fromLine, note: `imports ${e.specifier}` } });
  }
  const flowEdges = [...pairs.values()].sort((a, b) => b.count - a.count || a.from.localeCompare(b.from) || a.to.localeCompare(b.to));

  const edgeRows = flowEdges
    .slice(0, 16)
    .map(
      (e) =>
        `<tr><td><code class="path">${esc(areaLabel(e.from))}</code></td><td class="arrow">→</td><td><code class="path">${esc(areaLabel(e.to))}</code></td><td class="num">${e.count}</td><td>${citeHtml(e.citation)}</td></tr>`,
    )
    .join("");

  const topModules = model.hotspots.mostDependedOn
    .slice(0, 12)
    .map(
      (h) =>
        `<tr><td><code class="path">${esc(h.module)}</code></td><td class="num">${h.dependents}</td><td class="muted">${h.exports.map((x) => esc(x)).join(", ") || "–"}</td><td>${citesHtml(h.citations, 2)}</td></tr>`,
    )
    .join("");

  const external = model.edges.filter((e) => e.external !== null);
  const externalTop = new Map<string, number>();
  for (const e of external) externalTop.set(e.external!, (externalTop.get(e.external!) ?? 0) + 1);
  const externalList = [...externalTop.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([name, count]) => `<code>${esc(name)}</code> <span class="muted">${count}</span>`)
    .join(" · ");

  return `${renderFlowSvg(flowEdges)}
  <h3>Cross-area imports</h3>
  <table class="table ledger">
    <thead><tr><th>From</th><th></th><th>To</th><th class="num">Imports</th><th>First import</th></tr></thead>
    <tbody>${edgeRows || `<tr><td colspan="5" class="muted">No cross-area imports resolved.</td></tr>`}</tbody>
  </table>
  <h3>Most depended-on modules</h3>
  <table class="table ledger">
    <thead><tr><th>Module</th><th class="num">Dependents</th><th>Exports</th><th>Where they import it</th></tr></thead>
    <tbody>${topModules || `<tr><td colspan="4" class="muted">No resolved imports.</td></tr>`}</tbody>
  </table>
  <p class="footnote">${num(external.length)} imports point outside the repository${externalList ? `: ${externalList}` : ""}. They are kept in the JSON model but not drawn above.</p>`;
}

function renderWhereThingsLive(model: RepoModel): string {
  const rows = model.areas
    .map((area: AreaInfo) => {
      const exportsList = area.mainExports
        .slice(0, 5)
        .map((e) => `<code>${esc(e.name)}</code> <span class="muted">${citeHtml({ file: e.file, line: e.line })}</span>`)
        .join("<br>");
      const importedBy = area.importedBy
        .slice(0, 6)
        .map((x) => `${esc(areaLabel(x.area))} <span class="muted">×${x.count}</span>`)
        .join("<br>");
      return `<tr>
        <td><strong class="area-cell">${esc(area.name)}</strong><br><code class="path">${esc(areaLabel(area.dir))}</code></td>
        <td>${esc(area.purpose)}<br>${citesHtml(area.purposeCitations, 2)}</td>
        <td>${exportsList || `<span class="muted">–</span>`}</td>
        <td>${importedBy || `<span class="muted">nothing yet</span>`}</td>
      </tr>`;
    })
    .join("");
  return `<table class="table ledger">
    <thead><tr><th>Area</th><th>Purpose</th><th>Main exports</th><th>Imported by</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

function renderHotspots(model: RepoModel): string {
  const totalBytes = model.stats.bytes || 1;
  const largest = model.hotspots.largestAreas
    .map(
      (a) =>
        `<tr><td><code class="path">${esc(areaLabel(a.dir))}</code></td><td class="num">${num(a.fileCount)}</td><td class="num">${formatBytes(a.bytes)}</td><td class="num">${Math.round((a.bytes / totalBytes) * 100)}%</td><td>${citesHtml(a.citations, 2)}</td></tr>`,
    )
    .join("");

  const cycles = model.hotspots.cycles
    .slice(0, 20)
    .map(
      (c) => `<details class="cycle" open>
        <summary><span class="flag">cycle</span> ${c.modules.length} modules</summary>
        <ul class="modules">${c.modules.map((m) => `<li><code class="path">${esc(m)}</code></li>`).join("")}</ul>
        <p class="footnote">Closing imports: ${c.edges
          .slice(0, 6)
          .map((e) => `${citeHtml(e.citation)} <span class="muted">(${esc(e.from)} → ${esc(e.to)})</span>`)
          .join(", ")}</p>
      </details>`,
    )
    .join("");

  return `<h3>Largest areas</h3>
  <table class="table ledger"><thead><tr><th>Area</th><th class="num">Files</th><th class="num">Size</th><th class="num">Share</th><th>Largest files</th></tr></thead><tbody>${largest}</tbody></table>
  <h3>Import cycles</h3>
  ${cycles || `<p class="empty">No import cycles were found in the parsed modules.</p>`}`;
}

function renderEntryPoints(model: RepoModel): string {
  const groups = new Map<string, EntryPoint[]>();
  for (const e of model.entryPoints) {
    const list = groups.get(e.kind) ?? [];
    list.push(e);
    groups.set(e.kind, list);
  }
  const titles: Record<string, string> = {
    bin: "Binaries",
    main: "Library entry",
    "process-entry": "Process entries",
    "http-route": "HTTP routes and pages",
    "cli-command": "CLI commands",
    script: "npm scripts",
  };
  const order = ["bin", "main", "process-entry", "http-route", "cli-command", "script"];
  return order
    .filter((kind) => groups.has(kind))
    .map((kind) => {
      const all = groups.get(kind) ?? [];
      const rows = all
        .slice(0, 120)
        .map((e) => {
          const primary = e.citations[0];
          return `<tr><td><strong>${esc(e.name)}</strong></td><td class="muted">${esc(e.detail)}</td><td>${primary ? citeHtml(primary) : `<span class="muted">–</span>`}</td></tr>`;
        })
        .join("");
      return `<h3>${esc(titles[kind] ?? kind)} <span class="muted">${num(all.length)}</span></h3>
      <table class="table ledger"><thead><tr><th>Name</th><th>Detail</th><th>Citation</th></tr></thead><tbody>${rows}</tbody></table>
      ${all.length > 120 ? `<p class="muted">Showing first 120 of ${num(all.length)}.</p>` : ""}`;
    })
    .join("");
}

function renderUnsupported(model: RepoModel): string {
  if (model.unsupported.length === 0) {
    return `<p class="empty">Every code file was in a language the graph covers.</p>`;
  }
  const total = model.unsupported.reduce((sum, u) => sum + u.files, 0);
  const rows = model.unsupported
    .map(
      (u) =>
        `<tr><td>${esc(languageLabel(u.language))}</td><td class="num">${num(u.files)}</td><td>${esc(u.message)}<br><span class="muted">e.g. ${u.examples.map((x) => `<code>${esc(x)}</code>`).join(", ")} ${citesHtml(u.citations, 2)}</span></td></tr>`,
    )
    .join("");
  return `<p class="lead-note">${num(total)} files are recognized but not parsed. They are listed and counted, never guessed at.</p>
  <table class="table ledger"><thead><tr><th>Language</th><th class="num">Files</th><th>What the report says about them</th></tr></thead><tbody>${rows}</tbody></table>`;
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
        `<tr><td><code class="path">${esc(f.path)}</code></td><td>${roleMark(f.role)}</td><td>${esc(languageLabel(f.language))}</td><td class="num">${f.lines || "–"}</td><td class="num">${formatBytes(f.bytes)}</td><td class="muted">${esc(f.roleReason)}</td></tr>`,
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
      return `<tr><td><code class="path">${esc(area === "" ? "(root)" : area)}/</code></td><td>${roleMark(role)}</td><td>${esc(languageLabel(language as FileInfo["language"]))}</td><td class="num">${num(list.length)}</td><td class="num">${formatBytes(bytes)}</td><td>${citeHtml({ file: first.path, line: 1, note: "first of this group" })}</td></tr>`;
    })
    .join("");

  const bulkTotal = model.files.length - listed.length;
  return `<p class="lead-note">${num(listed.length)} code, config, script and test files listed one by one; ${num(bulkTotal)} content, data, style and asset files summarized by area. The JSON model lists every file.</p>
  <table class="table ledger"><thead><tr><th>File</th><th>Role</th><th>Language</th><th class="num">Lines</th><th class="num">Size</th><th>Role evidence</th></tr></thead><tbody>${rows}</tbody></table>
  <h3>Content, data, style and assets</h3>
  <table class="table ledger"><thead><tr><th>Area</th><th>Role</th><th>Language</th><th class="num">Files</th><th class="num">Size</th><th>Example</th></tr></thead><tbody>${bulkRows || `<tr><td colspan="6" class="muted">None.</td></tr>`}</tbody></table>`;
}

function renderWarnings(model: RepoModel): string {
  if (model.warnings.length === 0) return "";
  return `<section id="warnings" class="sec"><div class="sec-head"><span class="sec-num flag">!</span><h2>Warnings</h2></div>
    <div class="notice">${model.warnings.map((w) => `<p>${esc(w)}</p>`).join("")}</div></section>`;
}

function renderIndex(items: SectionItem[]): string {
  return `<ol>${items
    .map(
      (item) =>
        `<li><a href="#${item.id}"><span class="n">${String(item.n).padStart(2, "0")}</span><span class="t">${esc(item.title)}</span><span class="c">${esc(item.count)}</span></a></li>`,
    )
    .join("")}</ol>`;
}

function renderKey(): string {
  return `<div class="key">
    <h2>Key</h2>
    <ul>
      <li>${roleMark("entry")} ${roleMark("route")}</li>
      <li>${roleMark("source")} ${roleMark("script")}</li>
      <li>${roleMark("test")} ${roleMark("config")}</li>
      <li>${roleMark("docs")} ${roleMark("data")}</li>
      <li>${citeHtml({ file: "path/file.ts", line: 12 })} <span class="muted">claim</span></li>
    </ul>
  </div>`;
}

export function renderHtml(model: RepoModel): string {
  const resolved = model.edges.filter((e) => e.to !== null).length;
  const unparsed = model.unsupported.reduce((sum, u) => sum + u.files, 0);
  const items: SectionItem[] = [
    { n: 1, id: "overview", title: "Overview", count: `${num(model.stats.files)} files` },
    { n: 2, id: "tree", title: "Files & roles", count: `${num(model.areas.length)} areas` },
    { n: 3, id: "graph", title: "Import graph", count: `${num(resolved)} imports` },
    { n: 4, id: "live", title: "Where things live", count: `${num(model.areas.length)} areas` },
    { n: 5, id: "hotspots", title: "Hotspots", count: `${num(model.hotspots.cycles.length)} cycles` },
    { n: 6, id: "entries", title: "Entry points", count: num(model.entryPoints.length) },
    { n: 7, id: "unsupported", title: "Coverage", count: unparsed > 0 ? `${num(unparsed)} unparsed` : "complete" },
    { n: 8, id: "index", title: "File index", count: num(model.files.length) },
  ];
  const surveyed = model.generatedAt.slice(0, 10);

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(model.name)} · repo atlas</title>
<style>
:root {
  --paper: #F2F3EE; --sheet: #FBFBF7; --ink: #151815; --ink-2: #3C423C; --mute: #5F665C;
  --line: #D5D8CF; --line-strong: #A9AFA3; --pen: #1F49D6; --pen-soft: #E4E9FB;
  --flag: #B8321B; --flag-soft: #F7E4DF; --hover: #F0F2EC; --rule: rgba(21, 24, 21, 0.05);
  --mono: ui-monospace, "Cascadia Mono", "SF Mono", Menlo, Consolas, "Liberation Mono", monospace;
  --serif: Georgia, "Iowan Old Style", "Palatino Linotype", "Times New Roman", serif;
}
@media (prefers-color-scheme: dark) {
  :root {
    --paper: #101310; --sheet: #151915; --ink: #E8EBE2; --ink-2: #BFC5B9; --mute: #949C8F;
    --line: #2A302A; --line-strong: #424A40; --pen: #92AAFF; --pen-soft: #1B2340;
    --flag: #FF8B72; --flag-soft: #3A1B14; --hover: #1B201B; --rule: rgba(232, 235, 226, 0.045);
  }
}
* { box-sizing: border-box; }
html { scroll-behavior: smooth; scroll-padding-top: 16px; }
body {
  margin: 0; color: var(--ink); background-color: var(--paper);
  background-image: linear-gradient(var(--rule) 1px, transparent 1px), linear-gradient(90deg, var(--rule) 1px, transparent 1px);
  background-size: 28px 28px;
  font: 13px/1.6 var(--mono);
  -webkit-font-smoothing: antialiased;
}
::selection { background: var(--pen); color: var(--sheet); }
a { color: var(--pen); text-underline-offset: 2px; }
a:focus-visible, summary:focus-visible { outline: 2px solid var(--pen); outline-offset: 2px; }
code { font-family: var(--mono); font-size: 11.5px; color: var(--ink-2); overflow-wrap: anywhere; }
code.path { overflow-wrap: anywhere; }
.cite { color: var(--pen); border-bottom: 1px dotted currentColor; padding: 0; overflow-wrap: anywhere; }
.muted { color: var(--mute); }
.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.flag { color: var(--flag); }
.skip { position: absolute; left: -9999px; top: 0; }
.skip:focus { left: 12px; top: 12px; z-index: 10; background: var(--sheet); border: 1px solid var(--ink); padding: 8px 12px; }

.sheet { max-width: 1360px; margin: 22px auto; background: var(--sheet); border: 1px solid var(--line-strong); }

.masthead { padding: 26px 32px 0; border-bottom: 1px solid var(--ink); }
.masthead-top { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; font-size: 10.5px; letter-spacing: 0.14em; text-transform: uppercase; }
.wordmark { font-weight: 700; letter-spacing: 0.18em; }
.stamp { border: 1px solid var(--ink); padding: 3px 8px; letter-spacing: 0.12em; white-space: nowrap; }
.masthead h1 { font: 400 clamp(34px, 5vw, 56px)/1.02 var(--serif); letter-spacing: -0.02em; margin: 20px 0 10px; overflow-wrap: anywhere; }
.deck { max-width: 72ch; color: var(--ink-2); margin: 0 0 18px; }
.masthead-meta { display: flex; flex-wrap: wrap; gap: 6px 20px; padding: 0 0 16px; font-size: 11px; color: var(--mute); }
.masthead-meta b { color: var(--ink-2); font-weight: 500; }

.body { display: grid; grid-template-columns: 232px minmax(0, 1fr); }
.rail { border-right: 1px solid var(--line); padding: 22px 0 40px; }
.rail-inner { position: sticky; top: 0; padding: 0 20px; }
.rail h2 { font: 600 10px/1.4 var(--mono); letter-spacing: 0.16em; text-transform: uppercase; color: var(--mute); margin: 0 0 8px; }
.index ol { list-style: none; margin: 0 0 26px; padding: 0; }
.index li { border-top: 1px dotted var(--line-strong); }
.index a { display: grid; grid-template-columns: 2.5ch minmax(0, 1fr); gap: 0 8px; padding: 6px 0; color: var(--ink); text-decoration: none; }
.index a:hover .t { color: var(--pen); text-decoration: underline; text-underline-offset: 2px; }
.index .n { color: var(--pen); }
.index .c { grid-column: 2; font-size: 10.5px; color: var(--mute); }
.key ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 7px; }
.key li { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: center; }
.key .cite { font-size: 11px; }

main { padding: 6px 40px 64px; min-width: 0; }
.sec { padding: 26px 0 26px; border-bottom: 1px solid var(--line); }
.sec:last-of-type { border-bottom: none; }
.sec-head { display: flex; align-items: baseline; gap: 12px; margin-bottom: 4px; }
.sec-num { color: var(--pen); font-size: 11px; letter-spacing: 0.08em; }
h2 { font: 400 25px/1.15 var(--serif); letter-spacing: -0.01em; margin: 0; }
.sec-head .up { margin-left: auto; font-size: 10.5px; color: var(--mute); text-decoration: none; white-space: nowrap; }
.sec-head .up:hover { color: var(--pen); text-decoration: underline; }
h3 { font: 600 11px/1.4 var(--mono); letter-spacing: 0.14em; text-transform: uppercase; color: var(--ink-2); margin: 26px 0 8px; }
h3 .muted { font-weight: 400; letter-spacing: 0.04em; }
.lead-note { color: var(--ink-2); margin: 10px 0 14px; max-width: 80ch; }
.footnote { color: var(--mute); font-size: 11.5px; margin: 8px 0 0; }
.empty { color: var(--mute); margin: 12px 0; }

.metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(118px, 1fr)); border-top: 1px solid var(--ink); border-bottom: 1px solid var(--line); margin: 6px 0 20px; }
.metric { padding: 12px 14px 14px 0; border-right: 1px solid var(--line); }
.metric:last-child { border-right: none; }
.metric-value { font: 400 27px/1 var(--mono); letter-spacing: -0.03em; font-variant-numeric: tabular-nums; }
.metric-label { margin-top: 7px; font-size: 10px; letter-spacing: 0.14em; text-transform: uppercase; color: var(--mute); }

.table { width: 100%; border-collapse: collapse; margin: 6px 0 10px; table-layout: fixed; }
.table th { text-align: left; font: 600 10px/1.4 var(--mono); text-transform: uppercase; letter-spacing: 0.12em; color: var(--mute); padding: 6px 12px 6px 0; border-bottom: 1px solid var(--ink); }
.table td { padding: 7px 12px 7px 0; border-bottom: 1px solid var(--line); vertical-align: top; overflow-wrap: anywhere; }
.table tr:hover td { background: var(--hover); }
.table .arrow { color: var(--mute); width: 2ch; }
.table th.num, .table td.num { padding-right: 14px; }

.role { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; font-size: 11px; color: var(--ink-2); }
.role::before { content: ""; width: 7px; height: 7px; background: var(--mute); flex: none; }
.role-entry::before, .role-route::before { background: var(--pen); }
.role-source::before, .role-script::before { background: var(--ink-2); }
.role-config::before, .role-test::before, .role-docs::before, .role-style::before, .role-data::before, .role-asset::before { background: transparent; border: 1px solid var(--mute); }
.mark { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; }
.mark::before { content: ""; width: 6px; height: 6px; background: currentColor; }
.mark.pen { color: var(--pen); }
.mark.mute { color: var(--mute); }

details.area { border-top: 1px solid var(--line); padding: 8px 0 4px; }
details.area:first-of-type { border-top: none; }
details.area > summary { cursor: pointer; display: flex; gap: 12px; align-items: baseline; list-style: none; padding: 4px 0; }
details.area > summary::-webkit-details-marker { display: none; }
details.area > summary::before { content: "+"; color: var(--pen); width: 2ch; flex: none; font-size: 12px; }
details.area[open] > summary::before { content: "–"; }
.area-name { font: 400 19px/1.2 var(--serif); }
.area-meta { color: var(--mute); font-size: 11px; }
.area-purpose { margin: 4px 0 8px 3ch; color: var(--ink-2); max-width: 90ch; }
details.area .table { margin-left: 3ch; width: calc(100% - 3ch); }

.flow-figure { margin: 8px 0 18px; }
.flow { width: 100%; height: auto; display: block; }
.flow text { font-family: var(--mono); font-size: 11px; fill: var(--ink-2); }
.flow .count { fill: var(--mute); }
.flow .col-label { font-size: 9px; letter-spacing: 0.14em; text-transform: uppercase; fill: var(--mute); }
.flow path.track { fill: none; stroke: var(--pen); stroke-linecap: round; }
.flow circle { fill: var(--sheet); stroke: var(--pen); stroke-width: 1.5; }
.flow-figure figcaption { color: var(--mute); font-size: 11px; margin-top: 2px; }

details.cycle { border-left: 2px solid var(--flag); padding: 4px 0 4px 12px; margin: 10px 0; }
details.cycle summary { cursor: pointer; }
details.cycle summary .flag { font-weight: 600; }
ul.modules { list-style: none; padding: 0; margin: 8px 0; display: grid; gap: 2px; }

.notice { border: 1px solid var(--flag); background: var(--flag-soft); padding: 8px 12px; margin: 12px 0; }
.notice p { margin: 4px 0; }

footer { border-top: 1px solid var(--ink); padding: 14px 40px 22px; color: var(--mute); font-size: 11px; display: flex; justify-content: space-between; gap: 10px 24px; flex-wrap: wrap; }

@media (max-width: 900px) {
  .body { grid-template-columns: 1fr; }
  .rail { border-right: none; border-bottom: 1px solid var(--line); padding: 8px 0; }
  .rail-inner { position: static; }
  .index ol { display: flex; flex-wrap: wrap; gap: 0 16px; margin-bottom: 0; }
  .index li { border-top: none; }
  .index a { grid-template-columns: auto auto; gap: 0 6px; }
  .index .c { display: none; }
  .key { display: none; }
  main { padding: 0 20px 48px; }
  .masthead { padding: 20px 20px 0; }
  .masthead h1 { margin-top: 14px; }
  footer { padding: 14px 20px; }
  .sec-head { flex-wrap: wrap; }
  .table { display: block; overflow-x: auto; }
}
@media (prefers-reduced-motion: reduce) {
  html { scroll-behavior: auto; }
}
@media print {
  body { background: #fff; color: #000; font-size: 10px; }
  .sheet { border: none; margin: 0; max-width: none; }
  .rail, .skip, .up { display: none; }
  .body { display: block; }
  main { padding: 0; }
  .sec { break-inside: avoid-page; }
  a { color: inherit; text-decoration: none; }
  .table tr:hover td { background: none; }
}
</style>
</head>
<body id="top">
<a class="skip" href="#main">Skip to the map</a>
<div class="sheet">
<header class="masthead">
  <div class="masthead-top">
    <span class="wordmark">Repo Atlas</span>
    <span class="stamp">Surveyed ${esc(surveyed)} · v${esc(model.tool.version)}</span>
  </div>
  <h1>${esc(model.name)}</h1>
  <p class="deck">A read-only survey of the repository at <code>${esc(model.root)}</code>. Its code was never executed. Every claim carries a file and line you can open.</p>
  <div class="masthead-meta">
    <span>root <b>${esc(model.root)}</b></span>
    <span>surveyed <b>${esc(model.generatedAt)}</b></span>
    <span>tool <b>${esc(model.tool.name)} ${esc(model.tool.version)}</b></span>
  </div>
</header>
<div class="body">
  <aside class="rail">
    <div class="rail-inner">
      <nav class="index" aria-label="Sections">
        <h2>Index</h2>
        ${renderIndex(items)}
      </nav>
      ${renderKey()}
    </div>
  </aside>
  <main id="main">
    <section id="overview" class="sec">${sectionHead(items[0]!)}${renderStats(model)}</section>
    <section id="tree" class="sec">${sectionHead(items[1]!)}<p class="lead-note">Roles are inferred from each file's name and content, not only its extension.</p>${renderTree(model)}</section>
    <section id="graph" class="sec">${sectionHead(items[2]!)}${renderGraph(model)}</section>
    <section id="live" class="sec">${sectionHead(items[3]!)}<p class="lead-note">What each area is for, what it exports, and who imports it.</p>${renderWhereThingsLive(model)}</section>
    <section id="hotspots" class="sec">${sectionHead(items[4]!)}${renderHotspots(model)}</section>
    <section id="entries" class="sec">${sectionHead(items[5]!)}${renderEntryPoints(model)}</section>
    <section id="unsupported" class="sec">${sectionHead(items[6]!)}${renderUnsupported(model)}</section>
    ${renderWarnings(model)}
    <section id="index" class="sec">${sectionHead(items[7]!)}${renderFileIndex(model)}</section>
  </main>
</div>
<footer>
  <span>Generated by ${esc(model.tool.name)} ${esc(model.tool.version)}. The surveyed repository was read only; none of its code was executed.</span>
  <span>Model schema v${model.schemaVersion} · ${esc(model.generatedAt)}</span>
</footer>
</div>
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
