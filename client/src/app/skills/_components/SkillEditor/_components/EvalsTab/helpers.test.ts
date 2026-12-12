import { describe, it, expect } from "vitest";
import { defaultHostId, hostOptionLabel } from "./helpers";

const agents = [
  { id: "a1", name: "Off", enabled: false },
  { id: "a2", name: "Linked", enabled: true },
  { id: "a3", name: "Also linked", enabled: true },
  { id: "a4", name: "Unlinked", enabled: true },
];

describe("defaultHostId (AC-59)", () => {
  it("picks the first enabled agent whose skill links include the skill", () => {
    const links = { a1: [{ skill_id: "s1" }], a2: [{ skill_id: "s1" }], a3: [{ skill_id: "s1" }], a4: [] };
    // Expected: a1 is linked but disabled, so the first usable one is a2.
    expect(defaultHostId(agents, links, "s1")).toBe("a2");
  });

  it("is null when no enabled agent links the skill, or when the links have not loaded", () => {
    expect(defaultHostId(agents, { a1: [{ skill_id: "s1" }], a4: [{ skill_id: "other" }] }, "s1")).toBeNull();
    expect(defaultHostId(agents, {}, "s1")).toBeNull();
    expect(defaultHostId([], {}, "s1")).toBeNull();
  });
});

describe("hostOptionLabel (AC-68)", () => {
  it("marks a disabled agent, which is still listed and still usable as a host", () => {
    expect(hostOptionLabel({ name: "Off", enabled: false }, "(disabled)")).toBe("Off (disabled)");
    expect(hostOptionLabel({ name: "On", enabled: true }, "(disabled)")).toBe("On");
  });
});
