/* MultiAgentView — AC-7/AC-8: the pr parameter seeds ConfigureRun, and a same-route
   navigation that drops it (breadcrumb link) returns to the "Pick a pull request first" state. */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import React from "react";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import multiAgent from "../../../../../../../messages/en/multiAgent.json";
import prReview from "../../../../../../../messages/en/prReview.json";

let query = "pr=482";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/repos/repo1/multi-agent",
  useSearchParams: () => new URLSearchParams(query),
  useParams: () => ({ repoId: "repo1" }),
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/lib/repo-context", () => ({ useRepoNotFound: () => false }));

import { MultiAgentView } from "./MultiAgentView";

const AGENTS = [{ id: "a-sec", name: "Security", model: "m", enabled: true }];
const PULLS = [{ id: "pr-open", number: 482, title: "Add rate limiting", status: "open" }];

function tree(qc: QueryClient) {
  return (
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ multiAgent, prReview }}>
        <MultiAgentView repoId="repo1" />
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  query = "pr=482";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const json = (body: unknown) => ({ ok: true, status: 200, statusText: "x", json: async () => body }) as Response;
      if (url.endsWith("/agents/estimates")) return json([]);
      if (url.endsWith("/agents")) return json(AGENTS);
      if (url.endsWith("/repos/repo1/pulls")) return json(PULLS);
      return json([]);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("MultiAgentView", () => {
  it("AC-7/AC-8: dropping ?pr on the same route clears the selected PR and shows the empty state", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { rerender } = render(tree(qc));
    // Expected: PR #482 preselected, no empty state.
    expect(await screen.findByRole("button", { name: /#482/ })).toBeInTheDocument();
    expect(screen.queryByText("Pick a pull request first")).not.toBeInTheDocument();

    query = "";
    rerender(tree(qc));
    // Expected: the PR is forgotten, empty state shown, run disabled.
    expect(await screen.findByText("Pick a pull request first")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /#482/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Run multi-agent review/ })).toBeDisabled();
  });
});
