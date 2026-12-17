/**
 * Role inference from a file's name *and* its content.
 *
 * A `.ts` file is not automatically "source": it may be a test, a config, a
 * route handler or the CLI entry. Each decision records the evidence that
 * justified it, as citations, so the report can show its work.
 */

import type { Citation } from "./citations.js";
import { cite } from "./citations.js";
import type { FileRole } from "./model.js";
import type { Language } from "./language.js";

export interface RoleInput {
  relPath: string;
  language: Language;
  /** File text, or null when the content was skipped. */
  lines: string[] | null;
}

export interface RoleResult {
  role: FileRole;
  reason: string;
  citations: Citation[];
  isTest: boolean;
}

const TEST_FILE = /(^|\/)(__tests__|tests?|spec|e2e)\//i;
const TEST_NAME = /\.(test|spec)\.[a-z0-9]+$/i;
const CONFIG_NAME =
  /^(package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|tsconfig(\..+)?\.json|jsconfig\.json|\.npmrc|\.nvmrc|\.editorconfig|\.gitignore|\.gitattributes|Dockerfile|docker-compose\..+|Makefile|\.env(\..+)?|\.prettierrc.*|\.eslintrc.*|eslint\.config\..+|prettier\.config\..+|vite\.config\..+|vitest\.config\..+|astro\.config\..+|next\.config\..+|nuxt\.config\..+|playwright\.config\..+|tailwind\.config\..+|postcss\.config\..+|rollup\.config\..+|webpack\.config\..+|jest\.config\..+|turbo\.json|renovate\.json|netlify\.toml|vercel\.json)$/i;
const CONFIG_DIR = /^(config|configs|\.github|\.husky|\.vscode|\.devcontainer)(\/|$)/;
const SCRIPT_DIR = /^(scripts|bin|tools)\//;
const ROUTE_DIR = /(^|\/)(pages|routes|api|app)\//;
const DOCS_EXT = /\.(md|mdx)$/i;

const SHEBANG = /^#!\s*\S+/;
const ROUTE_HANDLER =
  /export\s+(?:const|async\s+function|function)\s+(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)\b|(?:app|router|server)\.(get|post|put|patch|delete|all|use)\s*\(|\.route\s*\(/;
const PROCESS_ENTRY = /process\.argv|import\.meta\.main|require\.main\s*===|import\.meta\.url\s*===/;

function firstMatch(lines: string[], pattern: RegExp): number | null {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    pattern.lastIndex = 0;
    if (pattern.test(line)) return i + 1;
  }
  return null;
}

export function inferRole(input: RoleInput): RoleResult {
  const { relPath, language, lines } = input;
  const name = relPath.slice(relPath.lastIndexOf("/") + 1);

  if (TEST_NAME.test(name) || TEST_FILE.test(relPath)) {
    return {
      role: "test",
      reason: "Test file by name or location.",
      citations: [cite(relPath, 1, "test file")],
      isTest: true,
    };
  }

  if (CONFIG_NAME.test(name) || CONFIG_DIR.test(relPath)) {
    return {
      role: "config",
      reason: "Configuration file by name or directory.",
      citations: [cite(relPath, 1, "configuration")],
      isTest: false,
    };
  }

  if (DOCS_EXT.test(name)) {
    return {
      role: "docs",
      reason: "Documentation by extension.",
      citations: [cite(relPath, 1, "documentation")],
      isTest: false,
    };
  }

  if (language === "css") {
    return {
      role: "style",
      reason: "Stylesheet by extension.",
      citations: [cite(relPath, 1, "stylesheet")],
      isTest: false,
    };
  }

  if (lines) {
    const shebang = firstMatch(lines, SHEBANG);
    if (shebang !== null) {
      return {
        role: "script",
        reason: "Executable script (shebang).",
        citations: [cite(relPath, shebang, "shebang")],
        isTest: false,
      };
    }
  }

  if (SCRIPT_DIR.test(relPath)) {
    return {
      role: "script",
      reason: "Lives in a scripts/ or bin/ directory.",
      citations: [cite(relPath, 1, "scripts directory")],
      isTest: false,
    };
  }

  if (lines) {
    const route = firstMatch(lines, ROUTE_HANDLER);
    if (route !== null && (ROUTE_DIR.test(relPath) || language === "typescript" || language === "javascript")) {
      return {
        role: "route",
        reason: "Declares an HTTP route handler.",
        citations: [cite(relPath, route, "route handler")],
        isTest: false,
      };
    }
  }

  if (ROUTE_DIR.test(relPath) && (language === "astro" || language === "typescript" || language === "javascript")) {
    return {
      role: "route",
      reason: "Page or API file in a routes directory.",
      citations: [cite(relPath, 1, "routes directory")],
      isTest: false,
    };
  }

  if (lines) {
    const proc = firstMatch(lines, PROCESS_ENTRY);
    if (proc !== null) {
      return {
        role: "entry",
        reason: "Reads process arguments or is the process entry.",
        citations: [cite(relPath, proc, "process entry")],
        isTest: false,
      };
    }
  }

  if (language === "json" || language === "yaml" || language === "toml" || language === "xml") {
    return {
      role: "data",
      reason: "Structured data file.",
      citations: [cite(relPath, 1, "data")],
      isTest: false,
    };
  }

  if (language === "html" || relPath.match(/\.(png|jpe?g|gif|svg|webp|ico|woff2?|ttf)$/i)) {
    return {
      role: "asset",
      reason: "Static asset.",
      citations: [cite(relPath, 1, "asset")],
      isTest: false,
    };
  }

  return {
    role: "source",
    reason: "Code file that is not a test, config, script or route.",
    citations: [cite(relPath, 1, "source")],
    isTest: false,
  };
}
