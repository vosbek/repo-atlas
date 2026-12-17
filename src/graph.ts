/**
 * Graph utilities over the import edges: dependents, cycles, reachability.
 */

import type { ImportEdge, CycleInfo } from "./model.js";
import { cite } from "./citations.js";

export interface ResolvedGraph {
  /** from -> set of to */
  out: Map<string, Set<string>>;
  /** to -> set of from */
  inn: Map<string, Set<string>>;
  /** from -> to -> first edge (for citations) */
  edgeMap: Map<string, Map<string, ImportEdge>>;
}

export function buildGraph(edges: ImportEdge[]): ResolvedGraph {
  const out = new Map<string, Set<string>>();
  const inn = new Map<string, Set<string>>();
  const edgeMap = new Map<string, Map<string, ImportEdge>>();
  for (const edge of edges) {
    if (edge.to === null) continue;
    if (!out.has(edge.from)) out.set(edge.from, new Set());
    if (!inn.has(edge.to)) inn.set(edge.to, new Set());
    out.get(edge.from)?.add(edge.to);
    inn.get(edge.to)?.add(edge.from);
    const byTarget = edgeMap.get(edge.from) ?? new Map<string, ImportEdge>();
    if (!byTarget.has(edge.to)) byTarget.set(edge.to, edge);
    edgeMap.set(edge.from, byTarget);
  }
  return { out, inn, edgeMap };
}

/**
 * Find import cycles with Tarjan's strongly connected components.
 * Only components with more than one module, or a self-loop, are cycles.
 */
export function findCycles(graph: ResolvedGraph): CycleInfo[] {
  const nodes = new Set<string>([...graph.out.keys(), ...graph.inn.keys()]);
  let index = 0;
  const indices = new Map<string, number>();
  const lowlinks = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const components: string[][] = [];

  const strongConnect = (v: string): void => {
    indices.set(v, index);
    lowlinks.set(v, index);
    index++;
    stack.push(v);
    onStack.add(v);
    for (const w of graph.out.get(v) ?? []) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlinks.set(v, Math.min(lowlinks.get(v) ?? 0, lowlinks.get(w) ?? 0));
      } else if (onStack.has(w)) {
        lowlinks.set(v, Math.min(lowlinks.get(v) ?? 0, indices.get(w) ?? 0));
      }
    }
    if (lowlinks.get(v) === indices.get(v)) {
      const component: string[] = [];
      let w: string;
      do {
        w = stack.pop() ?? "";
        onStack.delete(w);
        component.push(w);
      } while (w !== v && w !== "");
      components.push(component);
    }
  };

  for (const v of [...nodes].sort()) {
    if (!indices.has(v)) strongConnect(v);
  }

  const cycles: CycleInfo[] = [];
  for (const component of components) {
    const sorted = [...component].sort();
    const selfLoop = sorted.length === 1 && (graph.out.get(sorted[0] ?? "")?.has(sorted[0] ?? "") ?? false);
    if (sorted.length < 2 && !selfLoop) continue;
    const edges: CycleInfo["edges"] = [];
    const inComponent = new Set(sorted);
    for (const from of sorted) {
      for (const to of graph.out.get(from) ?? []) {
        if (!inComponent.has(to)) continue;
        const edge = graph.edgeMap.get(from)?.get(to);
        if (!edge) continue;
        edges.push({ from, to, citation: cite(edge.from, edge.fromLine, `imports ${edge.specifier}`) });
      }
    }
    cycles.push({ modules: sorted, edges });
  }
  return cycles.sort((a, b) => b.modules.length - a.modules.length || a.modules[0]!.localeCompare(b.modules[0]!));
}

/** Count of distinct modules that import `target`. */
export function dependentCount(graph: ResolvedGraph, target: string): number {
  return graph.inn.get(target)?.size ?? 0;
}
