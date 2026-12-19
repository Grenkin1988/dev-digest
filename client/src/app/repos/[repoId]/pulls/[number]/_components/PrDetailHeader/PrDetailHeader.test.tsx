/* PrDetailHeader — AC-6: the entry button opens the Multi-Agent page with this PR preselected. */
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../../../../messages/en/prReview.json";
import type { PrDetail } from "@/lib/types";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useParams: () => ({ repoId: "repo1" }),
}));
// The picker has its own test; here it is only a slot in the header.
vi.mock("../AgentPicker", () => ({ AgentPicker: () => <div data-testid="agent-picker" /> }));
vi.mock("../LatestMultiRunLink", () => ({
  LatestMultiRunLink: ({ prId }: { prId: string }) => <div data-testid="latest-multi-run" data-pr={prId} />,
}));

import { PrDetailHeader } from "./PrDetailHeader";

afterEach(() => {
  cleanup();
  push.mockReset();
});

const PR = {
  number: 482,
  title: "Add rate limiting",
  author: "ann",
  branch: "feat/rl",
  base: "main",
  additions: 12,
  deletions: 3,
  files_count: 2,
  status: "open",
} as unknown as PrDetail;

function renderHeader() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
      <PrDetailHeader
        pr={PR}
        prId="pr1"
        tab="overview"
        findingsCount={0}
        githubUrl={null}
        onSetTab={() => {}}
        onRunStart={() => {}}
        onRunsStarted={() => {}}
      />
    </NextIntlClientProvider>,
  );
}

describe("PrDetailHeader", () => {
  it("AC-6: the multi-agent button opens /repos/:repoId/multi-agent?pr=<number>", () => {
    renderHeader();
    fireEvent.click(screen.getByRole("button", { name: "Multi-agent review" }));
    // Expected: navigation to the new page with the PR number as the preselection parameter.
    expect(push).toHaveBeenCalledWith("/repos/repo1/multi-agent?pr=482");
  });

  it("AC-1: the agent picker replaces the old dropdown in the header", () => {
    renderHeader();
    // Expected: the picker is mounted for a loaded PR.
    expect(screen.getByTestId("agent-picker")).toBeInTheDocument();
  });

  it("mounts the latest multi-agent run link for this PR", () => {
    renderHeader();
    // Expected: the link component gets this PR's id (it hides itself when there is no run).
    expect(screen.getByTestId("latest-multi-run")).toHaveAttribute("data-pr", "pr1");
  });
});
