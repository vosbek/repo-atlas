# repo-atlas

An explainable map of a complex repository. Point it at a repo and it writes a JSON model plus a self-contained HTML report covering structure, roles, the import graph, where things live, hotspots and entry points. **Every claim cites `file:line`**, so you can open the exact line and check it.

```
repo-atlas scan <path> [--out <dir>] [--include <dir>]... [--json]
```

The scanned repository is **read-only input**. repo-atlas reads files; it never executes the scanned code, and it never writes inside the scanned tree.

## Quick start

```bash
npm install
npm run build

# Scan any local repo; output defaults to <path>/../repo-atlas-out/<repo-name>
node dist/cli.js scan /path/to/repo

# Or pick the output directory
node dist/cli.js scan . --out ./atlas-out

# Machine-readable summary on stdout
node dist/cli.js scan . --json
```

Then open `atlas-out/report.html` in a browser. The report has no external scripts, styles or fonts, so it works offline and can be attached or archived as-is.

Development:

```bash
npm test          # vitest: parser, scanner, graph, roles, resolution, citations, report, CLI
npm run typecheck # tsc --noEmit
npm run build     # tsc into dist/
npm run dev -- scan .   # run the TS CLI directly with tsx
```

## What the report contains

| Section | What it says | How to check it |
| --- | --- | --- |
| Overview | file and byte counts per language, and which languages get a real graph | the language table marks each as `graph` or `counted only` |
| File tree & roles | every area with its notable files, each file's inferred role (entry, route, source, test, config, script, docs, style, data, asset) and **why** | the `Why` column cites the line that justified the role |
| Import graph | area-to-area import flow, and the modules with the most dependents | each dependent is listed as an import line citation |
| Where things live | each area's purpose, its main exports, and which areas import it | exports cite their declaration line |
| Hotspots | largest areas and every import cycle (strongly connected components) | a cycle lists its modules and the imports that close it |
| Entry points | `bin`, `main`, process entries, HTTP routes/pages, CLI commands, npm scripts | each row cites `package.json` or the handler line |
| Language coverage | what was recognized but **not** parsed | explicit, per language, with examples |
| File index | every code, config, script and test file; content, data, style and asset files summarized per area | roles cite their evidence |

The JSON model (`repo-atlas.json`) carries the same data with `schemaVersion: 1` for other tools, and it lists **every** file, including the content and asset files the HTML index summarizes.

## How it works

```
walk (respects .gitignore, skips node_modules/.git/build output)
  → language detection
  → role inference (name + content)
  → TS/JS parser (imports and exports with line numbers)
  → specifier resolution (relative, extensionless, directory index, .js→.ts, workspace packages)
  → graph (dependents, Tarjan SCC for cycles)
  → areas, entry points, hotspots
  → JSON model → self-contained HTML report
```

Design choices worth knowing:

- **Citations are structural, not decorative.** Line numbers come from the parser and the package reader, and the test suite re-opens every cited file and checks the line exists.
- **Honest coverage.** TypeScript and JavaScript get the full graph. Other languages are listed, counted, and named in the report as unsupported rather than half-guessed.
- **No execution.** Only file reads. Symlinks are not followed.
- **Workspaces.** If a root `package.json` declares `workspaces`, every package becomes a boundary, and imports of a workspace package are attributed to it.

## Limitations

- The TS/JS parser is line-oriented, not a full AST. It handles static imports, type imports, dynamic `import()`, `require()`, re-exports and the common export forms. Computed or aliased module paths are not resolved.
- Only the root `.gitignore` is read, and only its simple name/glob patterns.
- Files over 2 MB or binary content are listed but not read.
- Non-TS/JS languages are not parsed in this slice.
- The HTML file index lists code-relevant files one by one and summarizes bulk content files, to keep the report small. The JSON model has every file.

## Layout

```
src/
  cli.ts        command line
  scan.ts       orchestration: files → model
  walk.ts       filesystem walk with ignore rules
  language.ts   language detection and support boundary
  roles.ts      role inference from name and content
  parser.ts     TS/JS import/export parser
  resolve.ts    specifier resolution, package boundaries
  packages.ts   package.json discovery and workspaces
  graph.ts      dependents and cycle detection
  areas.ts      "where things live"
  entries.ts    entry point detection
  output.ts     JSON + self-contained HTML report
  model.ts      the JSON model types
  citations.ts  citation type and helpers
test/           vitest suites and fixtures
```
