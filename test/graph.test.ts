import { describe, expect, it } from "vitest";
import { buildGraph, findCycles } from "../src/graph.js";
import type { ImportEdge } from "../src/model.js";

function edge(from: string, to: string | null, line = 1, specifier = `./${to}`): ImportEdge {
  return {
    from,
    fromLine: line,
    specifier,
    to,
    external: null,
    kind: "static",
    fromPackage: "",
    toPackage: to === null ? null : "",
  };
}

describe("buildGraph", () => {
  it("records out and in edges", () => {
    const graph = buildGraph([edge("a.ts", "b.ts"), edge("c.ts", "b.ts"), edge("b.ts", "d.ts")]);
    expect([...(graph.out.get("a.ts") ?? [])]).toEqual(["b.ts"]);
    expect([...(graph.inn.get("b.ts") ?? [])].sort()).toEqual(["a.ts", "c.ts"]);
  });

  it("ignores unresolved imports for the graph", () => {
    const graph = buildGraph([edge("a.ts", null, 1, "react")]);
    expect(graph.out.size).toBe(0);
    expect(graph.inn.size).toBe(0);
  });
});

describe("findCycles", () => {
  it("finds a two-module cycle with the closing import cited", () => {
    const cycles = findCycles(buildGraph([edge("a.ts", "b.ts", 1), edge("b.ts", "a.ts", 2)]));
    expect(cycles).toHaveLength(1);
    expect(cycles[0]!.modules).toEqual(["a.ts", "b.ts"]);
    const citations = cycles[0]!.edges.map((e) => `${e.citation.file}:${e.citation.line}`);
    expect(citations).toContain("a.ts:1");
    expect(citations).toContain("b.ts:2");
  });

  it("finds a self-loop", () => {
    const cycles = findCycles(buildGraph([edge("a.ts", "a.ts", 3)]));
    expect(cycles).toHaveLength(1);
    expect(cycles[0]!.modules).toEqual(["a.ts"]);
  });

  it("does not report a diamond as a cycle", () => {
    const cycles = findCycles(buildGraph([edge("a.ts", "b.ts"), edge("a.ts", "c.ts"), edge("b.ts", "d.ts"), edge("c.ts", "d.ts")]));
    expect(cycles).toHaveLength(0);
  });

  it("sorts larger cycles first", () => {
    const cycles = findCycles(
      buildGraph([edge("a.ts", "b.ts"), edge("b.ts", "a.ts"), edge("x.ts", "y.ts"), edge("y.ts", "z.ts"), edge("z.ts", "x.ts")]),
    );
    expect(cycles.map((c) => c.modules.length)).toEqual([3, 2]);
  });
});
