/**
 * The one-call convenience path used by the CLI: scan, then write outputs.
 */

import type { RepoModel } from "./model.js";
import { writeOutputs } from "./output.js";
import type { OutputPaths } from "./output.js";
import { scanRepo } from "./scan.js";
import type { ScanOptions } from "./scan.js";

export interface ScanRun {
  model: RepoModel;
  paths: OutputPaths;
}

export function scanToOutputs(inputPath: string, outDir: string, options: ScanOptions = {}): ScanRun {
  const model = scanRepo(inputPath, options);
  const paths = writeOutputs(model, outDir);
  return { model, paths };
}
