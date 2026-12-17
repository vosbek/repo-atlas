/**
 * Import specifier resolution and package boundary handling.
 */

import { existsSync, statSync } from "node:fs";
import { dirname, join, posix } from "node:path";

const TS_EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json"];
const RUNTIME_TO_SOURCE: Record<string, string[]> = {
  ".js": [".ts", ".tsx", ".js", ".jsx"],
  ".mjs": [".mts", ".mjs"],
  ".cjs": [".cts", ".cjs"],
  ".jsx": [".tsx", ".jsx"],
};

function isFile(abs: string): boolean {
  try {
    return statSync(abs).isFile();
  } catch {
    return false;
  }
}

/**
 * Resolve a relative specifier to a repo-relative file path using the same
 * conventions bundlers and Node use: explicit extension, extensionless,
 * directory index, and `.js` specifiers that actually point at `.ts` source.
 */
export function resolveRelative(
  fromRel: string,
  specifier: string,
  root: string,
): string | null {
  const baseDir = posix.dirname(fromRel) === "." ? "" : posix.dirname(fromRel);
  const target = posix.normalize(posix.join(baseDir, specifier));
  if (target.startsWith("..")) return null;
  const abs = join(root, ...target.split("/"));

  if (isFile(abs)) return target;

  // Append extensions first: a dot in the basename ("content.config") is not
  // an extension, and "a" may mean "a.ts".
  for (const candidateExt of TS_EXTENSIONS) {
    const candidate = `${target}${candidateExt}`;
    if (isFile(join(root, ...candidate.split("/")))) return candidate;
  }

  // Then extension replacement: "./a.js" in ESM source often means "a.ts".
  const ext = posix.extname(target);
  if (ext !== "") {
    const alternatives = RUNTIME_TO_SOURCE[ext] ?? [];
    const stem = target.slice(0, -ext.length);
    for (const alt of alternatives) {
      if (isFile(join(root, ...`${stem}${alt}`.split("/")))) return `${stem}${alt}`;
    }
    return null;
  }

  for (const candidateExt of TS_EXTENSIONS) {
    const candidate = posix.join(target, `index${candidateExt}`);
    if (isFile(join(root, ...candidate.split("/")))) return candidate;
  }
  return null;
}

/** npm package name from a bare specifier (`@scope/name` or `name`). */
export function externalPackageName(specifier: string): string | null {
  if (specifier.startsWith(".") || specifier.startsWith("/") || specifier.startsWith("#")) return null;
  if (specifier.startsWith("node:")) return specifier;
  const parts = specifier.split("/");
  if (specifier.startsWith("@")) return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : specifier;
  return parts[0] ?? specifier;
}

/** The package directory a file belongs to: the nearest ancestor package.json. */
export function packageDirOf(relPath: string, packageDirs: Set<string>): string {
  let dir = posix.dirname(relPath);
  if (dir === ".") dir = "";
  while (true) {
    if (packageDirs.has(dir)) return dir;
    if (dir === "") return "";
    dir = posix.dirname(dir);
    if (dir === ".") dir = "";
  }
}

/**
 * Map a bare specifier that names a workspace package (e.g. `@acme/ui`)
 * to that package's directory.
 */
export function resolveWorkspacePackage(
  specifier: string,
  workspaceNames: Map<string, string>,
): string | null {
  const parts = specifier.split("/");
  const candidates = specifier.startsWith("@")
    ? [`${parts[0]}/${parts[1] ?? ""}`, parts[0] ?? ""]
    : [parts[0] ?? ""];
  for (const c of candidates) {
    const dir = workspaceNames.get(c);
    if (dir !== undefined) return dir;
  }
  return null;
}

/** True when a path exists inside the scanned root. */
export function existsInRoot(root: string, relPath: string): boolean {
  return existsSync(join(root, ...relPath.split("/")));
}

export function dirOfFile(relPath: string): string {
  const dir = dirname(relPath);
  return dir === "." ? "" : dir.split("\\").join("/");
}
