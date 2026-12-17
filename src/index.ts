/**
 * Public API: `scanRepo` builds the model, `writeOutputs` writes the JSON and
 * HTML, and `renderHtml` turns a model into the report on its own.
 */

export { scanRepo, ScanError, TOOL_NAME, TOOL_VERSION } from "./scan.js";
export type { ScanOptions } from "./scan.js";
export { scanToOutputs } from "./run.js";
export type { ScanRun } from "./run.js";
export { writeOutputs, renderHtml, formatBytes } from "./output.js";
export type { OutputPaths } from "./output.js";
export { parseTsJs, stripComments } from "./parser.js";
export { resolveRelative, externalPackageName } from "./resolve.js";
export { buildGraph, findCycles } from "./graph.js";
export { inferRole } from "./roles.js";
export { detectLanguage, isGraphSupported } from "./language.js";
export type * from "./model.js";
export type { Citation } from "./citations.js";
export { formatCitation } from "./citations.js";
