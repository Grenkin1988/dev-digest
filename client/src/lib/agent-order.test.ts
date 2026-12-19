import { describe, it, expect } from "vitest";
import { sortAgentsByName } from "./agent-order";

describe("sortAgentsByName", () => {
  it("orders by name ignoring case without mutating the input", () => {
    const input = [{ name: "Security" }, { name: "architecture" }, { name: "Bugs" }];
    const out = sortAgentsByName(input);
    // Expected: case-insensitive alphabetical order.
    expect(out.map((a) => a.name)).toEqual(["architecture", "Bugs", "Security"]);
    // Expected: the caller's array keeps its original order.
    expect(input.map((a) => a.name)).toEqual(["Security", "architecture", "Bugs"]);
  });

  it("keeps the original order for equal names", () => {
    const out = sortAgentsByName([
      { name: "Same", id: "1" },
      { name: "same", id: "2" },
    ]);
    // Expected: a stable sort, ties stay in input order.
    expect(out.map((a) => a.id)).toEqual(["1", "2"]);
  });
});
