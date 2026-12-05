import { describe, it, expect } from "vitest";
import { activeKeyFor } from "./helpers";

describe("activeKeyFor (AC-40)", () => {
  it("highlights Project Context on /repos/:repoId/context and keeps the neighbours distinct", () => {
    expect(activeKeyFor("/repos/r1/context")).toBe("context");
    expect(activeKeyFor("/repos/r1/pulls")).toBe("pulls");
    expect(activeKeyFor("/repos/r1/pulls/482")).toBe("pulls");
    expect(activeKeyFor("/repos/r1/conventions")).toBe("conventions");
    expect(activeKeyFor("/agents/a1")).toBe("agents");
    expect(activeKeyFor("/skills")).toBe("skills");
    expect(activeKeyFor("/")).toBe("");
  });
});
