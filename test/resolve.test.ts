import { describe, expect, it } from "vitest";
import { externalPackageName, packageDirOf, resolveWorkspacePackage, resolveRelative } from "../src/resolve.js";
import { expandWorkspaceGlob } from "../src/packages.js";
import { makeFixture } from "./fixtures.js";

describe("resolveRelative", () => {
  it("resolves extensionless imports, directory indexes and .js->.ts", () => {
    const fixture = makeFixture({
      "src/a.ts": "",
      "src/b/index.ts": "",
      "src/c.ts": "",
    });
    try {
      expect(resolveRelative("src/main.ts", "./a", fixture.root)).toBe("src/a.ts");
      expect(resolveRelative("src/main.ts", "./b", fixture.root)).toBe("src/b/index.ts");
      expect(resolveRelative("src/main.ts", "./c.js", fixture.root)).toBe("src/c.ts");
      expect(resolveRelative("src/main.ts", "./missing", fixture.root)).toBeNull();
      expect(resolveRelative("src/main.ts", "../../escape", fixture.root)).toBeNull();
      expect(resolveRelative("src/main.ts", "./a.js", fixture.root)).toBe("src/a.ts");
    } finally {
      fixture.cleanup();
    }
  });

  it("treats a dot in the basename as part of the name, not an extension", () => {
    const fixture = makeFixture({
      "src/content.config.ts": "",
      "tests/unit/x.test.ts": "",
    });
    try {
      expect(resolveRelative("tests/unit/x.test.ts", "../../src/content.config", fixture.root)).toBe(
        "src/content.config.ts",
      );
    } finally {
      fixture.cleanup();
    }
  });
});

describe("externalPackageName", () => {
  it("extracts package names", () => {
    expect(externalPackageName("react")).toBe("react");
    expect(externalPackageName("react/jsx-runtime")).toBe("react");
    expect(externalPackageName("@scope/pkg/sub")).toBe("@scope/pkg");
    expect(externalPackageName("./local")).toBeNull();
    expect(externalPackageName("node:fs")).toBe("node:fs");
  });
});

describe("packageDirOf", () => {
  it("finds the nearest package directory", () => {
    const dirs = new Set(["", "packages/core", "packages/ui"]);
    expect(packageDirOf("packages/core/src/a.ts", dirs)).toBe("packages/core");
    expect(packageDirOf("packages/ui/x/y.ts", dirs)).toBe("packages/ui");
    expect(packageDirOf("scripts/a.ts", dirs)).toBe("");
  });
});

describe("resolveWorkspacePackage", () => {
  it("maps a workspace package name to its dir", () => {
    const names = new Map([
      ["@acme/ui", "packages/ui"],
      ["@acme/core", "packages/core"],
      ["utils", "packages/utils"],
    ]);
    expect(resolveWorkspacePackage("@acme/ui", names)).toBe("packages/ui");
    expect(resolveWorkspacePackage("@acme/ui/button", names)).toBe("packages/ui");
    expect(resolveWorkspacePackage("utils/deep", names)).toBe("packages/utils");
    expect(resolveWorkspacePackage("react", names)).toBeNull();
  });
});

describe("expandWorkspaceGlob", () => {
  it("expands simple workspace globs", () => {
    const dirs = ["packages/a", "packages/b", "apps/web", "tools"];
    expect(expandWorkspaceGlob("packages/*", dirs).sort()).toEqual(["packages/a", "packages/b"]);
    expect(expandWorkspaceGlob("apps/*", dirs)).toEqual(["apps/web"]);
    expect(expandWorkspaceGlob("tools", dirs)).toEqual(["tools"]);
    expect(expandWorkspaceGlob("missing/*", dirs)).toEqual([]);
  });
});
