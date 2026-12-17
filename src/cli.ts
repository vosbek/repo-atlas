#!/usr/bin/env node
/**
 * repo-atlas CLI.
 *
 *   repo-atlas scan <path> [--out <dir>] [--include <dir>]... [--json]
 *
 * Scans a local repository read-only and writes a JSON model plus a
 * self-contained HTML report.
 */

import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { scanToOutputs } from "./run.js";
import { ScanError } from "./scan.js";
import { TOOL_NAME, TOOL_VERSION } from "./scan.js";

const USAGE = `${TOOL_NAME} ${TOOL_VERSION}

Usage:
  repo-atlas scan <path> [options]

Options:
  --out <dir>        Output directory (default: <path>/../repo-atlas-out/<repo-name>)
  --include <dir>    Only walk this subdirectory (repeatable)
  --json             Print the model summary as JSON instead of text
  -h, --help         Show this help

The scanned repository is read only. Its code is never executed.
`;

export interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** Run the CLI with already-split args; keeps it testable without process.exit. */
export function runCli(argv: string[]): CliResult {
  const [command, ...rest] = argv;
  if (command === undefined || command === "-h" || command === "--help" || command === "help") {
    return { code: 0, stdout: USAGE, stderr: "" };
  }
  if (command === "--version" || command === "-v") {
    return { code: 0, stdout: `${TOOL_NAME} ${TOOL_VERSION}\n`, stderr: "" };
  }
  if (command !== "scan") {
    return { code: 2, stdout: "", stderr: `Unknown command: ${command}\n\n${USAGE}` };
  }

  let values: { out?: string; include?: string[]; json?: boolean; help?: boolean };
  let positionals: string[];
  try {
    const parsed = parseArgs({
      args: rest,
      allowPositionals: true,
      options: {
        out: { type: "string" },
        include: { type: "string", multiple: true },
        json: { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
    });
    values = parsed.values;
    positionals = parsed.positionals;
  } catch (err) {
    return { code: 2, stdout: "", stderr: `${(err as Error).message}\n\n${USAGE}` };
  }

  if (values.help) return { code: 0, stdout: USAGE, stderr: "" };
  const target = positionals[0];
  if (target === undefined) {
    return { code: 2, stdout: "", stderr: `Missing <path>.\n\n${USAGE}` };
  }

  const root = resolve(target);
  const outDir = values.out !== undefined ? resolve(values.out) : defaultOutDir(root);

  try {
    const { model, paths } = scanToOutputs(root, outDir, values.include ? { include: values.include } : {});
    if (values.json) {
      const summary = {
        repo: model.name,
        root: model.root,
        files: model.stats.files,
        modules: model.modules.length,
        resolvedImports: model.edges.filter((e) => e.to !== null).length,
        areas: model.areas.length,
        entryPoints: model.entryPoints.length,
        cycles: model.hotspots.cycles.length,
        unsupported: model.unsupported.map((u) => ({ language: u.language, files: u.files })),
        outputs: paths,
      };
      return { code: 0, stdout: JSON.stringify(summary, null, 2) + "\n", stderr: "" };
    }
    const lines = [
      `${model.name}: ${model.stats.files} files, ${model.modules.length} graph modules, ${model.edges.filter((e) => e.to !== null).length} resolved imports`,
      `  areas: ${model.areas.length}, entry points: ${model.entryPoints.length}, cycles: ${model.hotspots.cycles.length}`,
      ...model.unsupported.map((u) => `  unsupported: ${u.language} (${u.files} files, listed only)`),
      `model:  ${paths.modelPath}`,
      `report: ${paths.htmlPath}`,
    ];
    return { code: 0, stdout: lines.join("\n") + "\n", stderr: "" };
  } catch (err) {
    if (err instanceof ScanError) return { code: 1, stdout: "", stderr: `${err.message}\n` };
    return { code: 1, stdout: "", stderr: `Scan failed: ${(err as Error).message}\n` };
  }
}

export function defaultOutDir(root: string): string {
  const name = root.split(/[\\/]/).filter(Boolean).pop() ?? "repo";
  return resolve(root, "..", "repo-atlas-out", name);
}

const isMain = (() => {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  return resolve(entry) === resolve(fileURLToPath(import.meta.url));
})();

if (isMain) {
  const result = runCli(process.argv.slice(2));
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  process.exitCode = result.code;
}
