/**
 * Output: the JSON model and a self-contained HTML report.
 *
 * The HTML is designed like a printed report from a company that cares about
 * typography: near-white paper, hairline rules, one accent, and figures set
 * as type rather than boxed cards. It embeds its data and all styling inline,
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

/** A role marker: a small dot whose color groups the roles, plus the word. */
function roleMark(role: string): string {
  return `<span class="role role-${esc(role)}">${esc(role)}</span>`;
}

interface SectionItem {
  id: string;
  title: string;
  count: string;
}

function sectionHead(item: SectionItem): string {
  return `<div class="sec-head"><h2>${esc(item.title)}</h2><a class="up" href="#top" aria-label="Back to index">↑</a></div>`;
}

function countDot(kind: "graph" | "counted"): string {
  return kind === "graph"
    ? `<span class="mark accent">graph</span>`
    : `<span class="mark mute">counted only</span>`;
}

/** The language share bar: bytes by language, monochrome except graph-backed ones. */
function renderShare(model: RepoModel): string {
  const langs = model.stats.byLanguage.slice().sort((a, b) => b.bytes - a.bytes);
  const total = langs.reduce((sum, l) => sum + l.bytes, 0) || 1;
  const shown = langs.slice(0, 6);
  const restBytes = langs.slice(6).reduce((sum, l) => sum + l.bytes, 0);

  let graphSeen = 0;
  let plainSeen = 0;
  const segments = shown.map((l) => {
    const pct = (l.bytes / total) * 100;
    const style = l.graphSupported
      ? `--seg: var(--accent); --level: ${[1, 0.55][graphSeen++ % 2]}`
      : `--seg: var(--ink); --level: ${[0.55, 0.38, 0.26, 0.18][plainSeen++ % 4]}`;
    return { label: languageLabel(l.language), pct, kind: l.graphSupported ? "graph" : "counted", style };
  });
  if (restBytes > 0) {
    segments.push({ label: "Other", pct: (restBytes / total) * 100, kind: "counted", style: `--seg: var(--ink); --level: 0.1` });
  }

  const bar = segments
    .map(
      (s) =>
        `<span class="seg" style="${s.style}; width:${s.pct.toFixed(3)}%" title="${esc(s.label)}: ${s.pct.toFixed(1)}%"></span>`,
    )
    .join("");
  const legend = segments
    .map(
      (s) =>
        `<li><span class="swatch" style="${s.style}"></span><span class="legend-name">${esc(s.label)}</span><span class="legend-pct">${s.pct < 1 && s.pct > 0 ? "<1" : Math.round(s.pct)}%</span></li>`,
    )
    .join("");

  const aria = segments.map((s) => `${s.label} ${Math.round(s.pct)} percent`).join(", ");
  return `<div class="share">
    <div class="share-bar" role="img" aria-label="Share of bytes by language: ${esc(aria)}">${bar}</div>
    <ul class="share-legend">${legend}</ul>
  </div>`;
}

function renderStats(model: RepoModel): string {
  const resolved = model.edges.filter((e) => e.to !== null).length;
  const figures: [string, string][] = [
    [num(model.stats.files), "Files"],
    [formatBytes(model.stats.bytes), "On disk"],
    [num(model.areas.length), "Areas"],
    [num(model.modules.length), "Graph modules"],
    [num(resolved), "Resolved imports"],
    [num(model.entryPoints.length), "Entry points"],
  ];
  const languages = model.stats.byLanguage
    .slice(0, 10)
    .map(
      (l) =>
        `<tr><td>${esc(languageLabel(l.language))}</td><td class="num">${num(l.files)}</td><td class="num">${formatBytes(l.bytes)}</td><td>${countDot(l.graphSupported ? "graph" : "counted")}</td></tr>`,
    )
    .join("");
  return `<div class="figures">${figures
    .map(
      ([value, label]) =>
        `<div class="figure"><div class="figure-value">${value}</div><div class="figure-label">${label}</div></div>`,
    )
    .join("")}</div>
  <h3>Languages by size</h3>
  ${renderShare(model)}
  <table class="table">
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
      .join(", ");
    sections.push(`<details class="area" ${area.dir === "" || area.dir === "src" ? "open" : ""}>
      <summary><span class="area-name">${esc(area.dir === "" ? "(root files)" : area.dir + "/")}</span>
        <span class="area-meta">${num(area.fileCount)} files · ${formatBytes(area.bytes)}${langs ? ` · ${esc(langs)}` : ""}</span></summary>
      <p class="area-purpose">${esc(area.purpose)} ${citesHtml(area.purposeCitations, 2)}</p>
      <table class="table">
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
  const rowH = 32;
  const height = Math.max(left.length, right.length) * rowH + top + 6;
  const leftY = new Map(left.map(([name], i) => [name, top + i * rowH]));
  const rightY = new Map(right.map(([name], i) => [name, top + i * rowH]));
  const maxCount = Math.max(...edges.map((e) => e.count));
  const xL = 200;
  const xR = 580;
  const width = 780;

  const tracks = edges
    .map((e) => {
      const y1 = (leftY.get(e.from) ?? top) + 0.5;
      const y2 = (rightY.get(e.to) ?? top) + 0.5;
      const w = 1 + Math.log2(e.count + 1) * 1.5;
      const o = 0.22 + 0.6 * (e.count / maxCount);
      const d = `M${xL} ${y1} C ${xL + 120} ${y1}, ${xR - 120} ${y2}, ${xR} ${y2}`;
      return `<path class="track" d="${d}" stroke-width="${w.toFixed(2)}" style="opacity:${o.toFixed(2)}"><title>${esc(areaLabel(e.from))} imports ${esc(areaLabel(e.to))}: ${e.count}</title></path>`;
    })
    .join("");

  const node = (name: string, total: number, x: number, y: number, side: "left" | "right"): string => {
    const r = 2.5 + Math.min(4.5, Math.sqrt(total) / 2);
    const anchor = side === "left" ? "end" : "start";
    const tx = side === "left" ? x - 12 : x + 12;
    return `<circle cx="${x}" cy="${y + 0.5}" r="${r.toFixed(1)}"></circle>
      <text x="${tx}" y="${y + 4}" text-anchor="${anchor}">${esc(areaLabel(name))}<tspan class="count" dx="6">${total}</tspan></text>`;
  };

  const leftNodes = left.map(([name, total]) => node(name, total, xL, leftY.get(name) ?? top, "left")).join("");
  const rightNodes = right.map(([name, total]) => node(name, total, xR, rightY.get(name) ?? top, "right")).join("");

  return `<figure class="flow-figure">
    <svg class="flow" viewBox="0 0 ${width} ${height}" role="img" aria-label="Import flow between areas">
      <text class="col-label" x="${xL}" y="12" text-anchor="end">Importing area</text>
      <text class="col-label" x="${xR}" y="12" text-anchor="start">Imported area</text>
      ${tracks}
      ${leftNodes}
      ${rightNodes}
    </svg>
    <figcaption>Track weight and station size scale with import count. Hover a track for its exact count; the number after each area is its total.</figcaption>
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
  <table class="table">
    <thead><tr><th>From</th><th></th><th>To</th><th class="num">Imports</th><th>First import</th></tr></thead>
    <tbody>${edgeRows || `<tr><td colspan="5" class="muted">No cross-area imports resolved.</td></tr>`}</tbody>
  </table>
  <h3>Most depended-on modules</h3>
  <table class="table">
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
        <td><span class="area-cell">${esc(area.name)}</span><br><code class="path">${esc(areaLabel(area.dir))}</code></td>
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
        <summary><span class="flag">Cycle</span> · ${c.modules.length} modules</summary>
        <ul class="modules">${c.modules.map((m) => `<li><code class="path">${esc(m)}</code></li>`).join("")}</ul>
        <p class="footnote">Closing imports: ${c.edges
          .slice(0, 6)
          .map((e) => `${citeHtml(e.citation)} <span class="muted">(${esc(e.from)} → ${esc(e.to)})</span>`)
          .join(", ")}</p>
      </details>`,
    )
    .join("");

  return `<h3>Largest areas</h3>
  <table class="table"><thead><tr><th>Area</th><th class="num">Files</th><th class="num">Size</th><th class="num">Share</th><th>Largest files</th></tr></thead><tbody>${largest}</tbody></table>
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
          return `<tr><td><span class="entry-name">${esc(e.name)}</span></td><td class="muted">${esc(e.detail)}</td><td>${primary ? citeHtml(primary) : `<span class="muted">–</span>`}</td></tr>`;
        })
        .join("");
      return `<h3>${esc(titles[kind] ?? kind)} <span class="muted">${num(all.length)}</span></h3>
      <table class="table"><thead><tr><th>Name</th><th>Detail</th><th>Citation</th></tr></thead><tbody>${rows}</tbody></table>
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
  <table class="table"><thead><tr><th>Language</th><th class="num">Files</th><th>What the report says about them</th></tr></thead><tbody>${rows}</tbody></table>`;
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
  <table class="table"><thead><tr><th>File</th><th>Role</th><th>Language</th><th class="num">Lines</th><th class="num">Size</th><th>Role evidence</th></tr></thead><tbody>${rows}</tbody></table>
  <h3>Content, data, style and assets</h3>
  <table class="table"><thead><tr><th>Area</th><th>Role</th><th>Language</th><th class="num">Files</th><th class="num">Size</th><th>Example</th></tr></thead><tbody>${bulkRows || `<tr><td colspan="6" class="muted">None.</td></tr>`}</tbody></table>`;
}

function renderWarnings(model: RepoModel): string {
  if (model.warnings.length === 0) return "";
  return `<section id="warnings" class="sec"><div class="sec-head"><h2>Warnings</h2></div>
    <div class="notice">${model.warnings.map((w) => `<p>${esc(w)}</p>`).join("")}</div></section>`;
}

function renderIndex(items: SectionItem[]): string {
  return `<ol>${items
    .map(
      (item) =>
        `<li><a href="#${item.id}"><span class="t">${esc(item.title)}</span><span class="c">${esc(item.count)}</span></a></li>`,
    )
    .join("")}</ol>`;
}

function renderKey(): string {
  return `<div class="key">
    <h2>Legend</h2>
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
    { id: "overview", title: "Overview", count: `${num(model.stats.files)} files` },
    { id: "tree", title: "Files and roles", count: `${num(model.areas.length)} areas` },
    { id: "graph", title: "Import graph", count: `${num(resolved)} imports` },
    { id: "live", title: "Where things live", count: `${num(model.areas.length)} areas` },
    { id: "hotspots", title: "Hotspots", count: `${num(model.hotspots.cycles.length)} cycles` },
    { id: "entries", title: "Entry points", count: num(model.entryPoints.length) },
    { id: "unsupported", title: "Coverage", count: unparsed > 0 ? `${num(unparsed)} unparsed` : "complete" },
    { id: "index", title: "File index", count: num(model.files.length) },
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
  --bg: #FBFBFD; --surface: #FFFFFF; --ink: #1D1D1F; --ink-2: #424245; --mute: #5F5F64;
  --hairline: #D2D2D7; --hairline-soft: #E8E8ED; --accent: #0066CC; --hover: #F5F5F7;
  --flag: #B2400A; --flag-soft: #FBF0E8;
  --sans: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Segoe UI", "Helvetica Neue", Helvetica, Arial, sans-serif;
  --mono: "SF Mono", ui-monospace, "Cascadia Mono", Menlo, Consolas, "Liberation Mono", monospace;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #000000; --surface: #1C1C1E; --ink: #F5F5F7; --ink-2: #C7C7CC; --mute: #8E8E93;
    --hairline: #38383A; --hairline-soft: #2C2C2E; --accent: #4DA3FF; --hover: #161618;
    --flag: #FF9F0A; --flag-soft: #2C2110;
  }
}
* { box-sizing: border-box; }
html { scroll-behavior: smooth; scroll-padding-top: 24px; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.55 var(--sans); -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility; }
::selection { background: var(--accent); color: #fff; }
a { color: var(--accent); text-decoration: none; }
a:hover { text-decoration: underline; text-underline-offset: 2px; }
a:focus-visible, summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; border-radius: 2px; }
code { font-family: var(--mono); font-size: 12px; color: var(--ink-2); overflow-wrap: anywhere; }
.cite { color: var(--accent); }
.cite:hover { text-decoration: underline; text-underline-offset: 2px; }
.muted { color: var(--mute); }
.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.flag { color: var(--flag); font-weight: 500; }
.skip { position: absolute; left: -9999px; top: 0; }
.skip:focus { left: 16px; top: 16px; z-index: 10; background: var(--surface); border: 1px solid var(--ink); border-radius: 8px; padding: 10px 14px; }

.page { max-width: 1240px; margin: 0 auto; padding: 0 40px; }

.masthead { padding: 72px 0 8px; }
.eyebrow { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; font-size: 13px; color: var(--mute); }
.eyebrow .brand { color: var(--ink); font-weight: 600; }
.masthead h1 { font: 600 clamp(44px, 7vw, 76px)/1.02 var(--sans); letter-spacing: -0.035em; margin: 28px 0 18px; overflow-wrap: anywhere; }
.deck { max-width: 62ch; color: var(--mute); font-size: clamp(17px, 1.6vw, 21px); line-height: 1.45; letter-spacing: -0.005em; margin: 0 0 22px; }
.deck code { font-size: 0.82em; }
.masthead-meta { display: flex; flex-wrap: wrap; gap: 6px 18px; font-size: 13px; color: var(--mute); padding-bottom: 34px; border-bottom: 1px solid var(--hairline); }

.body { display: grid; grid-template-columns: 208px minmax(0, 1fr); gap: 56px; }
.rail { padding: 36px 0 40px; }
.rail-inner { position: sticky; top: 24px; }
.rail h2 { font-size: 12px; font-weight: 500; color: var(--mute); margin: 0 0 10px; letter-spacing: 0; }
.index ol { list-style: none; margin: 0 0 32px; padding: 0; }
.index li { margin: 0; }
.index a { display: flex; justify-content: space-between; gap: 10px; padding: 5px 0; color: var(--ink); font-size: 14px; }
.index a:hover { color: var(--accent); text-decoration: none; }
.index .c { color: var(--mute); font-size: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.key ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.key li { display: flex; flex-wrap: wrap; gap: 4px 14px; align-items: center; }

main { padding: 36px 0 80px; min-width: 0; }
.sec { padding: 0 0 64px; }
.sec + .sec { padding-top: 8px; }
.sec-head { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; margin: 0 0 6px; }
h2 { font: 600 30px/1.15 var(--sans); letter-spacing: -0.02em; margin: 0; }
.sec-head .up { color: var(--mute); font-size: 14px; }
.sec-head .up:hover { color: var(--accent); text-decoration: none; }
h3 { font: 600 17px/1.35 var(--sans); letter-spacing: -0.01em; color: var(--ink); margin: 36px 0 10px; }
h3 .muted { font-weight: 400; margin-left: 4px; }
.lead-note { color: var(--mute); margin: 14px 0 22px; max-width: 72ch; font-size: 15px; }
.footnote { color: var(--mute); font-size: 13px; margin: 10px 0 0; max-width: 80ch; }
.empty { color: var(--mute); margin: 16px 0; }

.figures { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 40px 48px; padding: 34px 0 40px; margin: 0 0 12px; }
.figure-value { font-size: clamp(34px, 3.4vw, 46px); line-height: 1; font-weight: 500; letter-spacing: -0.03em; font-variant-numeric: tabular-nums; }
.figure-label { margin-top: 10px; font-size: 14px; color: var(--mute); }

.share { margin: 0 0 26px; }
.share-bar { display: flex; height: 12px; border-radius: 6px; overflow: hidden; background: var(--hairline-soft); }
.seg { display: block; height: 100%; background: var(--seg); opacity: var(--level); }
.seg + .seg { box-shadow: -1px 0 0 var(--bg); }
.share-legend { list-style: none; display: flex; flex-wrap: wrap; gap: 8px 24px; padding: 0; margin: 14px 0 0; }
.share-legend li { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--ink-2); }
.swatch { width: 9px; height: 9px; border-radius: 2px; background: var(--seg); opacity: var(--level); }
.legend-pct { color: var(--mute); font-variant-numeric: tabular-nums; }

.table { width: 100%; border-collapse: collapse; margin: 4px 0 12px; table-layout: fixed; }
.table th { text-align: left; font-size: 12px; font-weight: 500; color: var(--mute); padding: 8px 16px 8px 0; border-bottom: 1px solid var(--hairline); }
.table td { padding: 11px 16px 11px 0; border-bottom: 1px solid var(--hairline-soft); vertical-align: top; font-size: 14px; overflow-wrap: anywhere; }
.table tr:hover td { background: var(--hover); }
.table .arrow { color: var(--mute); width: 2ch; }
.table th.num, .table td.num { padding-right: 18px; }

.role { display: inline-flex; align-items: center; gap: 7px; white-space: nowrap; font-size: 13px; color: var(--ink-2); }
.role::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: var(--hairline); border: 1px solid var(--mute); flex: none; }
.role-entry::before, .role-route::before { background: var(--accent); border-color: var(--accent); }
.role-source::before, .role-script::before { background: var(--ink-2); border-color: var(--ink-2); }
.mark { display: inline-flex; align-items: center; gap: 7px; font-size: 13px; }
.mark::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.mark.accent { color: var(--accent); }
.mark.mute { color: var(--mute); }

details.area { border-bottom: 1px solid var(--hairline-soft); padding: 12px 0 6px; }
details.area:first-of-type { border-top: 1px solid var(--hairline-soft); }
details.area > summary { cursor: pointer; display: flex; gap: 14px; align-items: baseline; list-style: none; padding: 4px 0; }
details.area > summary::-webkit-details-marker { display: none; }
details.area > summary::before { content: "+"; color: var(--mute); width: 1.5ch; flex: none; font-size: 16px; }
details.area[open] > summary::before { content: "−"; }
.area-name { font-size: 19px; font-weight: 600; letter-spacing: -0.015em; }
.area-meta { color: var(--mute); font-size: 13px; }
.area-purpose { margin: 6px 0 10px 2.5ch; color: var(--mute); max-width: 84ch; font-size: 14px; }
details.area .table { margin-left: 2.5ch; width: calc(100% - 2.5ch); }

.flow-figure { margin: 18px 0 30px; }
.flow { width: 100%; height: auto; display: block; }
.flow text { font-family: var(--sans); font-size: 12px; fill: var(--ink-2); }
.flow .count { fill: var(--mute); font-variant-numeric: tabular-nums; }
.flow .col-label { font-size: 11px; fill: var(--mute); }
.flow path.track { fill: none; stroke: var(--accent); stroke-linecap: round; }
.flow circle { fill: var(--bg); stroke: var(--accent); stroke-width: 1.25; }
.flow-figure figcaption { color: var(--mute); font-size: 13px; margin-top: 6px; max-width: 80ch; }

details.cycle { border-left: 2px solid var(--flag); padding: 2px 0 2px 16px; margin: 14px 0; }
details.cycle summary { cursor: pointer; font-size: 15px; }
ul.modules { list-style: none; padding: 0; margin: 10px 0; display: grid; gap: 3px; }

.notice { border: 1px solid var(--flag); background: var(--flag-soft); border-radius: 10px; padding: 10px 16px; margin: 16px 0; }
.notice p { margin: 4px 0; }

footer { border-top: 1px solid var(--hairline); padding: 24px 0 40px; color: var(--mute); font-size: 13px; display: flex; justify-content: space-between; gap: 10px 24px; flex-wrap: wrap; }

@media (max-width: 900px) {
  .page { padding: 0 22px; }
  .masthead { padding-top: 40px; }
  .body { grid-template-columns: 1fr; gap: 0; }
  .rail { border-bottom: 1px solid var(--hairline); padding: 8px 0 4px; }
  .rail-inner { position: static; }
  .index ol { display: flex; flex-wrap: wrap; gap: 0 18px; margin-bottom: 10px; }
  .index a { gap: 6px; }
  .index .c { display: none; }
  .key { display: none; }
  main { padding: 28px 0 56px; }
  .figures { gap: 28px 32px; padding: 26px 0 30px; }
  .sec { padding-bottom: 44px; }
  h2 { font-size: 25px; }
  .table { display: block; overflow-x: auto; }
}
@media (prefers-reduced-motion: reduce) {
  html { scroll-behavior: auto; }
}
@media print {
  body { background: #fff; color: #000; font-size: 11px; }
  .page { max-width: none; padding: 0; }
  .rail, .skip, .up { display: none; }
  .body { display: block; }
  main { padding: 0; }
  .sec { break-inside: avoid-page; padding-bottom: 28px; }
  .masthead { padding-top: 0; }
  a { color: inherit; }
  .table tr:hover td { background: none; }
  .figure-value { font-size: 26px; }
}
</style>
</head>
<body id="top">
<a class="skip" href="#main">Skip to the map</a>
<div class="page">
<header class="masthead">
  <div class="eyebrow"><span class="brand">Repo Atlas</span><span>Read-only survey · ${esc(surveyed)}</span></div>
  <h1>${esc(model.name)}</h1>
  <p class="deck">A survey of the repository at <code>${esc(model.root)}</code>. Its code was never executed. Every claim carries a file and line you can open.</p>
  <div class="masthead-meta">
    <span>${esc(model.root)}</span>
    <span>Surveyed ${esc(model.generatedAt)}</span>
    <span>${esc(model.tool.name)} ${esc(model.tool.version)}</span>
  </div>
</header>
<div class="body">
  <aside class="rail">
    <div class="rail-inner">
      <nav class="index" aria-label="Sections">
        <h2>Contents</h2>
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
  <span>Model schema v${model.schemaVersion}</span>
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
