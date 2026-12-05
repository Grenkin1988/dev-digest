import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { screen, cleanup, fireEvent } from "@testing-library/react";
import type { Skill } from "@devdigest/shared";
import { renderApp, stubApi } from "@/test/project-context";

const hoisted = vi.hoisted(() => ({
  repo: { repoId: "r1" as string | null, activeRepo: { id: "r1", full_name: "acme/payments-api" } as unknown, reposLoaded: true },
  push: vi.fn(),
}));
vi.mock("@/lib/repo-context", () => ({ useActiveRepo: () => hoisted.repo }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: hoisted.push }) }));

import { ContextTab } from "./ContextTab";
import { serializeAttached } from "./helpers";

const SKILL = { id: "sk1", name: "Breaking change" } as Skill;
const docs = [
  { path: "docs/setup.md", type: "docs", tokens: 300, too_large: false, used_by: { agents: 0, skills: 0 } },
  { path: "specs/errors.md", type: "specs", tokens: 420, too_large: false, used_by: { agents: 0, skills: 1 } },
];
const list = { state: "available", docs, truncated: false, total: 2, search_roots: ["**/{specs,docs}/**/*.md"] };

beforeEach(() => {
  hoisted.repo = { repoId: "r1", activeRepo: { id: "r1", full_name: "acme/payments-api" }, reposLoaded: true };
  hoisted.push.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("skill ContextTab (AC-27)", () => {
  it("shows the badge, the inheritance text, 'Serializes as' in stored order and the token footer", async () => {
    stubApi({
      "GET /repos/r1/context": { body: list },
      "GET /skills/sk1/repos/r1/context": {
        body: {
          state: "available",
          attached: [
            { path: "specs/errors.md", missing: false, type: "specs", tokens: 420, too_large: false },
            { path: "docs/setup.md", missing: false, type: "docs", tokens: 300, too_large: false },
          ],
        },
      },
    });
    renderApp(<ContextTab skill={SKILL} />);

    expect(await screen.findByText("2 attached")).toBeInTheDocument();
    expect(screen.getByText("Any agent using this skill inherits these documents for this repository.")).toBeInTheDocument();
    const box = screen.getByTestId("serializes-as");
    expect(box).toHaveTextContent("Serializes as");
    expect(box.querySelector("pre")?.textContent).toBe("## Project context\nspecs/errors.md\ndocs/setup.md");
    expect(screen.getByText("≈ 720 tokens")).toBeInTheDocument();
  });

  it("hides 'Serializes as' when nothing is attached; not-cloned and no-repo states", async () => {
    stubApi({
      "GET /repos/r1/context": { body: list },
      "GET /skills/sk1/repos/r1/context": { body: { state: "available", attached: [] } },
    });
    renderApp(<ContextTab skill={SKILL} />);
    expect(await screen.findByText("0 attached")).toBeInTheDocument();
    expect(screen.queryByTestId("serializes-as")).not.toBeInTheDocument();
    cleanup();

    stubApi({ "GET /skills/sk1/repos/r1/context": { body: { state: "not_available", attached: [] } } });
    renderApp(<ContextTab skill={SKILL} />);
    expect(await screen.findByText("This repository isn’t cloned or synced yet.")).toBeInTheDocument();
    cleanup();

    hoisted.repo = { repoId: null, activeRepo: null, reposLoaded: true };
    renderApp(<ContextTab skill={SKILL} />);
    fireEvent.click(screen.getByRole("button", { name: "Add a repository" }));
    expect(hoisted.push).toHaveBeenCalledWith("/onboarding");
  });

  it("serializeAttached is the heading then one path per line", () => {
    expect(serializeAttached([{ path: "a/b.md", missing: false }, { path: "c.md", missing: true }])).toBe(
      "## Project context\na/b.md\nc.md",
    );
  });
});
