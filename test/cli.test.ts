import { describe, expect, it } from "vitest";
import { runCli, defaultOutDir } from "../src/cli.js";
import { makeFixture, MONOREPO } from "./fixtures.js";

describe("cli", () => {
  it("prints usage with no command", () => {
    const r = runCli([]);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("repo-atlas scan");
  });

  it("rejects an unknown command", () => {
    const r = runCli(["frobnicate"]);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("Unknown command");
  });

  it("requires a path for scan", () => {
    const r = runCli(["scan"]);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("Missing <path>");
  });

  it("errors clearly on a missing directory", () => {
    const r = runCli(["scan", "C:/definitely/not/here"]);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("Not a directory");
  });

  it("scans a fixture and reports outputs", () => {
    const fixture = makeFixture(MONOREPO);
    try {
      const out = defaultOutDir(fixture.root);
      const r = runCli(["scan", fixture.root, "--out", out]);
      expect(r.code).toBe(0);
      expect(r.stdout).toContain("fixture-mono");
      expect(r.stdout).toContain("report:");
    } finally {
      fixture.cleanup();
    }
  });

  it("supports --json summaries", () => {
    const fixture = makeFixture(MONOREPO);
    try {
      const out = defaultOutDir(fixture.root);
      const r = runCli(["scan", fixture.root, "--out", out, "--json"]);
      expect(r.code).toBe(0);
      const summary = JSON.parse(r.stdout);
      expect(summary.repo).toBe("fixture-mono");
      expect(summary.files).toBeGreaterThan(0);
      expect(summary.outputs.htmlPath).toContain("report.html");
    } finally {
      fixture.cleanup();
    }
  });
});
