import { describe, it, expect } from "vitest";
import { evalOwnerPath, evalRunBody } from "./eval";

describe("eval run requests", () => {
  const agent = { kind: "agent", id: "a1" } as const;
  const skill = { kind: "skill", id: "s1" } as const;

  it("AC-55: an agent run is a full run with an empty body, or a single-case run with case_id", () => {
    // Expected: the contract's EvalRunStart is `{}` for a full run and `{case_id}` for one case.
    expect(evalRunBody({ owner: agent })).toEqual({});
    expect(evalRunBody({ owner: agent, caseId: "c1" })).toEqual({ case_id: "c1" });
  });

  it("AC-59: a skill run carries the host agent id, plus case_id for a single case", () => {
    // Expected: EvalSkillRunStart is `{host_agent_id, case_id?}`.
    expect(evalRunBody({ owner: skill, hostAgentId: "h1" })).toEqual({ host_agent_id: "h1" });
    expect(evalRunBody({ owner: skill, hostAgentId: "h1", caseId: "c1" })).toEqual({ host_agent_id: "h1", case_id: "c1" });
  });

  it("addresses the suite of an agent under /agents and of a skill under /skills", () => {
    expect(evalOwnerPath(agent)).toBe("/agents/a1");
    expect(evalOwnerPath(skill)).toBe("/skills/s1");
  });
});
