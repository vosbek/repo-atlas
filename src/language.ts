/**
 * Language detection and the honest line we draw at the edge of support.
 *
 * Supported deeply: TypeScript / JavaScript / JSX / TSX (graph + exports).
 * Everything else is recognized by name so the report can say what it is and
 * that it was only counted, never guessed at.
 */

export type Language =
  | "typescript"
  | "javascript"
  | "json"
  | "markdown"
  | "css"
  | "html"
  | "yaml"
  | "toml"
  | "shell"
  | "python"
  | "go"
  | "rust"
  | "java"
  | "csharp"
  | "sql"
  | "xml"
  | "astro"
  | "svelte"
  | "vue"
  | "other";

const BY_EXTENSION: Record<string, Language> = {
  ".ts": "typescript",
  ".mts": "typescript",
  ".cts": "typescript",
  ".tsx": "typescript",
  ".js": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".jsx": "javascript",
  ".json": "json",
  ".jsonc": "json",
  ".md": "markdown",
  ".mdx": "markdown",
  ".css": "css",
  ".scss": "css",
  ".html": "html",
  ".htm": "html",
  ".yml": "yaml",
  ".yaml": "yaml",
  ".toml": "toml",
  ".sh": "shell",
  ".bash": "shell",
  ".ps1": "shell",
  ".py": "python",
  ".go": "go",
  ".rs": "rust",
  ".java": "java",
  ".cs": "csharp",
  ".sql": "sql",
  ".xml": "xml",
  ".astro": "astro",
  ".svelte": "svelte",
  ".vue": "vue",
};

const BY_FILENAME: Record<string, Language> = {
  Dockerfile: "other",
  Makefile: "other",
};

export function extensionOf(relPath: string): string {
  const base = relPath.slice(relPath.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  return dot === -1 ? "" : base.slice(dot).toLowerCase();
}

export function detectLanguage(relPath: string): Language {
  const base = relPath.slice(relPath.lastIndexOf("/") + 1);
  const byName = BY_FILENAME[base];
  if (byName) return byName;
  return BY_EXTENSION[extensionOf(relPath)] ?? "other";
}

/** Languages we can parse into a real module graph. */
export function isGraphSupported(lang: Language): boolean {
  return lang === "typescript" || lang === "javascript";
}

/** Languages that contain declarations worth an area-purpose summary. */
export function isCode(lang: Language): boolean {
  return (
    lang === "typescript" ||
    lang === "javascript" ||
    lang === "python" ||
    lang === "go" ||
    lang === "rust" ||
    lang === "java" ||
    lang === "csharp" ||
    lang === "astro" ||
    lang === "svelte" ||
    lang === "vue"
  );
}

export const SUPPORTED_GRAPH_LANGUAGES: Language[] = ["typescript", "javascript"];

export function languageLabel(lang: Language): string {
  switch (lang) {
    case "typescript":
      return "TypeScript";
    case "javascript":
      return "JavaScript";
    default:
      return lang.charAt(0).toUpperCase() + lang.slice(1);
  }
}
