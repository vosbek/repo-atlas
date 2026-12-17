/**
 * Entry point detection from package.json fields, scripts, HTTP route
 * handlers and CLI command declarations. Every entry carries citations.
 */

import { posix } from "node:path";
import type { Citation } from "./citations.js";
import { cite } from "./citations.js";
import type { EntryPoint } from "./model.js";
import type { ParsedPackage } from "./packages.js";

function normBinPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/^\.\//, "");
}

export function entriesFromPackages(packages: ParsedPackage[]): EntryPoint[] {
  const entries: EntryPoint[] = [];
  for (const pkg of packages) {
    const pkgFile = pkg.info.dir === "" ? "package.json" : `${pkg.info.dir}/package.json`;
    const { raw, lines } = pkg;
    const lineOf = (key: string): number => {
      const re = new RegExp(`"${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"\\s*:`);
      for (let i = 0; i < lines.length; i++) if (re.test(lines[i] ?? "")) return i + 1;
      return 1;
    };
    const lineOfKeyOr = (key: string, fallback: string): number => {
      const re = new RegExp(`"${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"\\s*:`);
      return lines.some((l) => re.test(l)) ? lineOf(key) : lineOf(fallback);
    };
    // Paths inside package.json are relative to the package, not the repo.
    const fromPackage = (p: string): string => {
      const rel = normBinPath(p);
      return pkg.info.dir === "" ? rel : `${pkg.info.dir}/${rel}`;
    };
    if (raw.bin !== undefined) {
      const bins = typeof raw.bin === "string" ? { [pkg.info.name]: raw.bin } : raw.bin;
      for (const [name, target] of Object.entries(bins)) {
        const file = fromPackage(target);
        const line = lineOfKeyOr(name, "bin");
        entries.push({
          kind: "bin",
          name,
          file: pkgFile,
          line,
          detail: `bin "${name}" -> ${file}`,
          citations: [cite(pkgFile, line, `bin entry ${name}`), cite(file, 1, "bin target")],
        });
      }
    }
    if (raw.main !== undefined) {
      const file = fromPackage(raw.main);
      const line = lineOf("main");
      entries.push({
        kind: "main",
        name: pkg.info.name,
        file: pkgFile,
        line,
        detail: `main -> ${file}`,
        citations: [cite(pkgFile, line, "main entry"), cite(file, 1, "main target")],
      });
    }
    for (const [name, command] of Object.entries(raw.scripts ?? {})) {
      const line = lineOf(name);
      entries.push({
        kind: "script",
        name: `npm run ${name}`,
        file: pkgFile,
        line,
        detail: command,
        citations: [cite(pkgFile, line, `script "${name}": ${command}`)],
      });
    }
  }
  return entries;
}

const ROUTE_DECL =
  /\bexport\s+(?:const|async\s+function|function)\s+(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)\b|\bResponse\.json|new\s+Response\s*\(/;
const ROUTER_CALL =
  /\b(?:app|router|server|fastify)\.(get|post|put|patch|delete|all|use)\s*\(\s*(['"`])([^'"`]+)\2/;
const CLI_COMMAND = /\.command\s*\(\s*(['"`])([^'"`]+)\1/;

export interface SourceForRoutes {
  file: string;
  lines: string[];
}

/**
 * Detect HTTP routes and CLI commands in a source file.
 * `routeDir` files (pages/api, routes, app) are treated as route modules even
 * when they only export a handler object.
 */
export function entriesFromSource(source: SourceForRoutes, isRouteDir: boolean): EntryPoint[] {
  const entries: EntryPoint[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < source.lines.length; i++) {
    const line = source.lines[i] ?? "";
    const lineNo = i + 1;
    const routeMatch = line.match(ROUTE_DECL);
    if (routeMatch && (routeMatch[1] || isRouteDir) ) {
      const method = routeMatch[1] ?? "route";
      const key = `http:${method}:${lineNo}`;
      if (!seen.has(key)) {
        seen.add(key);
        entries.push({
          kind: "http-route",
          name: method,
          file: source.file,
          line: lineNo,
          detail: line.trim().slice(0, 160),
          citations: [cite(source.file, lineNo, `HTTP ${method} handler`)],
        });
      }
    }
    const routerMatch = line.match(ROUTER_CALL);
    if (routerMatch) {
      const method = (routerMatch[1] ?? "").toUpperCase();
      const path = routerMatch[3] ?? "";
      const key = `router:${method}:${path}:${lineNo}`;
      if (!seen.has(key)) {
        seen.add(key);
        entries.push({
          kind: "http-route",
          name: `${method} ${path}`,
          file: source.file,
          line: lineNo,
          detail: line.trim().slice(0, 160),
          citations: [cite(source.file, lineNo, `router ${method} ${path}`)],
        });
      }
    }
    const cliMatch = line.match(CLI_COMMAND);
    if (cliMatch) {
      const name = cliMatch[2] ?? "";
      const key = `cli:${name}:${lineNo}`;
      if (!seen.has(key)) {
        seen.add(key);
        entries.push({
          kind: "cli-command",
          name,
          file: source.file,
          line: lineNo,
          detail: line.trim().slice(0, 160),
          citations: [cite(source.file, lineNo, `CLI command ${name}`)],
        });
      }
    }
  }
  return entries;
}

/** Normalize an Astro file path to the URL route it serves. */
export function astroRoutePath(relPath: string): string | null {
  if (!relPath.startsWith("src/pages/") || !relPath.endsWith(".astro")) return null;
  let route = relPath.slice("src/pages/".length, -".astro".length);
  route = route.replace(/\/index$/, "");
  // Rest parameters first: [...page] is a catch-all, [id] is a dynamic segment.
  route = route.replace(/\[\.\.\.([^\]]+)\]/g, "*$1");
  route = route.replace(/\[([^\]]+)\]/g, ":$1");
  if (route === "index") return "/";
  return "/" + route;
}

export function routeEntry(relPath: string, line: number): EntryPoint {
  const route = astroRoutePath(relPath) ?? relPath;
  return {
    kind: "http-route",
    name: route,
    file: relPath,
    line,
    detail: "Page route",
    citations: [cite(relPath, line, "page route")],
  };
}

export function isRouteDirFile(relPath: string): boolean {
  return /(^|\/)(pages|routes|app)\//.test(relPath) || /(^|\/)api\//.test(relPath);
}

export function packageFileOf(dir: string): string {
  return dir === "" ? "package.json" : posix.join(dir, "package.json");
}
