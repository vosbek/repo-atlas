import { describe, expect, it } from "vitest";
import { citationIsValid, findAllLines, findLine, formatCitation, cite, citeRange } from "../src/citations.js";

describe("citation helpers", () => {
  it("formats a single line and a range", () => {
    expect(formatCitation(cite("src/a.ts", 4))).toBe("src/a.ts:4");
    expect(formatCitation(citeRange("src/a.ts", 4, 9))).toBe("src/a.ts:4-9");
    expect(formatCitation(citeRange("src/a.ts", 4, 4))).toBe("src/a.ts:4");
  });

  it("finds the first matching line, 1-based", () => {
    const source = { file: "x.ts", lines: ["// header", "import a from './a';", "import b from './b';"] };
    expect(findLine(source, /^import/)).toBe(2);
    expect(findLine(source, /nothing/)).toBeNull();
  });

  it("finds every matching line", () => {
    const source = { file: "x.ts", lines: ["import a", "const x = 1;", "import b"] };
    expect(findAllLines(source, /^import/)).toEqual([1, 3]);
  });

  it("validates citations against the real line count", () => {
    expect(citationIsValid(cite("a.ts", 1), 3)).toBe(true);
    expect(citationIsValid(cite("a.ts", 3), 3)).toBe(true);
    expect(citationIsValid(cite("a.ts", 4), 3)).toBe(false);
    expect(citationIsValid(cite("a.ts", 0), 3)).toBe(false);
    expect(citationIsValid(citeRange("a.ts", 2, 4), 3)).toBe(false);
    expect(citationIsValid(citeRange("a.ts", 3, 2), 5)).toBe(false);
  });
});
