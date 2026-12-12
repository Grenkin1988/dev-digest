import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord, PrFile, ReviewRecord } from "@devdigest/shared";
import prReview from "../../../../../../../../messages/en/prReview.json";
import shell from "../../../../../../../../messages/en/shell.json";
import brief from "../../../../../../../../messages/en/brief.json";

const h = vi.hoisted(() => ({
  usePrComments: vi.fn(),
  usePrReviews: vi.fn(),
  useCreatePrComment: vi.fn(),
  useFindingAction: vi.fn(),
  useSmartDiff: vi.fn(),
  mutate: vi.fn(),
}));

vi.mock("@/lib/hooks/reviews", () => ({
  usePrComments: h.usePrComments,
  usePrReviews: h.usePrReviews,
  useCreatePrComment: h.useCreatePrComment,
  useFindingAction: h.useFindingAction,
}));
vi.mock("@/lib/hooks/smart-diff", () => ({ useSmartDiff: h.useSmartDiff }));

import { EvalCaseActionProvider } from "@/components/finding-card";
import { DiffTab } from "./DiffTab";

const PATCH = "@@ -10,2 +10,3 @@\n const a = 1;\n+const window = 2;\n const z = 3;";
const FILES: PrFile[] = [
  { path: "src/config.ts", additions: 1, deletions: 0, patch: PATCH },
  { path: "docs/guide.md", additions: 1, deletions: 0, patch: "@@ -1 +1,2 @@\n a\n+docs-line" },
];
const entry = (path: string) => ({ path, additions: 1, deletions: 0, finding_lines: [] as number[] });
const SMART = {
  groups: [
    { role: "core", files: [entry("src/config.ts")] },
    { role: "docs", files: [entry("docs/guide.md")] },
  ],
  split_suggestion: { too_big: false, total_lines: 2, proposed_splits: [] },
};

const FINDING: FindingRecord = {
  id: "f1",
  severity: "CRITICAL",
  category: "security",
  title: "Untrusted window header",
  file: "src/config.ts",
  start_line: 11,
  end_line: 11,
  rationale: "Rationale.",
  suggestion: null,
  confidence: 0.9,
  kind: "finding",
  trifecta_components: null,
  evidence: null,
  review_id: "r1",
  accepted_at: null,
  dismissed_at: null,
};

const REVIEW: ReviewRecord = {
  id: "r1",
  pr_id: "pr1",
  agent_id: "a1",
  run_id: null,
  agent_name: "Agent",
  kind: "review",
  verdict: "comment",
  summary: null,
  score: 80,
  model: null,
  grounding: null,
  created_at: "2026-11-20T10:00:00Z",
  findings: [FINDING],
};

function setup(reviews: ReviewRecord[], target?: { file: string; line: number | null } | null) {
  h.usePrReviews.mockReturnValue({ data: reviews });
  render(
    <NextIntlClientProvider locale="en" messages={{ prReview, shell, brief }}>
      <DiffTab prId="pr1" files={FILES} target={target} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  h.mutate.mockReset();
  h.usePrComments.mockReset();
  h.usePrReviews.mockReset();
  h.useSmartDiff.mockReset();
  h.usePrComments.mockReturnValue({ data: [] });
  h.useCreatePrComment.mockReturnValue({ isPending: false, mutateAsync: vi.fn() });
  h.useFindingAction.mockReturnValue({ mutate: h.mutate, isPending: false, variables: undefined });
  h.useSmartDiff.mockReturnValue({ data: SMART, isError: false });
});

afterEach(cleanup);

describe("DiffTab", () => {
  it("opens in smart order with findings visible, toggles to original order and back", () => {
    setup([REVIEW]);
    expect(screen.getByText(/Reviewer-ordered diff/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Core logic/ })).toBeInTheDocument();
    // finding card visible by default
    expect(screen.getByText("Untrusted window header")).toBeInTheDocument();
    expect(screen.queryByText("Review not run yet")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Original order" }));
    expect(screen.getByText(/Files changed/)).toBeInTheDocument();
    expect(screen.queryByText("Core logic")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Original order" })).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: "Smart order" }));
    expect(screen.getByText(/Reviewer-ordered diff/)).toBeInTheDocument();
  });

  it("falls back to the flat original order when the smart-diff grouping fails", () => {
    h.useSmartDiff.mockReturnValue({ data: undefined, isError: true });
    setup([REVIEW]);
    // Title follows what is rendered: the flat list, not the reviewer-ordered groups.
    expect(screen.getByText(/Files changed/)).toBeInTheDocument();
    expect(screen.queryByText(/Reviewer-ordered diff/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Core logic/ })).not.toBeInTheDocument();
    // The toggle shows "Original order" and won't offer "Smart order".
    expect(screen.getByRole("button", { name: "Original order" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Smart order" })).toBeDisabled();
    // Both files are listed (docs included, which smart order would collapse) and the
    // finding still sits on its line in the flat list.
    expect(screen.getByText("src/config.ts")).toBeInTheDocument();
    expect(screen.getByText("docs/guide.md")).toBeInTheDocument();
    expect(screen.getByText("Untrusted window header")).toBeInTheDocument();
    expect(screen.getByText("blocker")).toBeInTheDocument();
  });

  it("says the review has not run when there are no reviews", () => {
    setup([]);
    expect(screen.getByText("Review not run yet")).toBeInTheDocument();
  });

  it("the show/hide toggle hides and restores GitHub comments and finding cards", () => {
    h.usePrComments.mockReturnValue({
      data: [
        {
          id: 1,
          path: "src/config.ts",
          line: 11,
          original_line: 11,
          side: "RIGHT",
          body: "GitHub reviewer note",
          user: "octocat",
          created_at: "2026-11-20T10:00:00Z",
          html_url: "https://github.com/o/r/pull/1#c1",
          in_reply_to_id: null,
          is_outdated: false,
        },
      ],
    });
    setup([REVIEW]);
    expect(screen.getByText("GitHub reviewer note")).toBeInTheDocument();
    expect(screen.getByText("Untrusted window header")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Hide comments & findings (2)" }));
    expect(screen.queryByText("GitHub reviewer note")).not.toBeInTheDocument();
    expect(screen.queryByText("Untrusted window header")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show comments & findings (2)" }));
    expect(screen.getByText("GitHub reviewer note")).toBeInTheDocument();
    expect(screen.getByText("Untrusted window header")).toBeInTheDocument();
  });

  it("Dismiss on a diff card calls the finding action with the PR id", () => {
    setup([REVIEW]);
    fireEvent.click(screen.getByRole("button", { name: /Dismiss/ }));
    expect(h.mutate).toHaveBeenCalledWith({ findingId: "f1", action: "dismiss", prId: "pr1" });
  });
});

describe("DiffTab deep-link target (AC-47, AC-48)", () => {
  const scrollIntoView = vi.fn();
  beforeEach(() => {
    scrollIntoView.mockReset();
    Element.prototype.scrollIntoView = scrollIntoView;
  });
  afterEach(() => {
    // @ts-expect-error restore jsdom's lack of the method
    delete Element.prototype.scrollIntoView;
  });

  it("a target file that is not in the diff shows a notice and scrolls nowhere", () => {
    setup([REVIEW], { file: "src/gone.ts", line: 4 });
    expect(screen.getByRole("status")).toHaveTextContent("File not in this PR's diff");
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(document.querySelector('[data-diff-target="true"]')).toBeNull();
    // the diff itself still renders
    expect(screen.getByText("src/config.ts")).toBeInTheDocument();
  });

  it("a target that is in the diff shows no notice, opens its collapsed docs group and scrolls to the line", () => {
    setup([], { file: "docs/guide.md", line: 2 });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Docs & specs/ })).toHaveAttribute("aria-expanded", "true");
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toBe(document.querySelector('[data-new-line="2"]'));
  });

  it("keeps the smart order and the order toggle when there is a target", () => {
    setup([REVIEW], { file: "docs/guide.md", line: null });
    expect(screen.getByText(/Reviewer-ordered diff/)).toBeInTheDocument();
    const groups = screen
      .getAllByRole("button")
      .map((b) => b.textContent ?? "")
      .filter((t) => /^(Core logic|Docs & specs)/.test(t));
    expect(groups[0]).toContain("Core logic");
    expect(groups[1]).toContain("Docs & specs");

    fireEvent.click(screen.getByRole("button", { name: "Original order" }));
    expect(screen.getByText(/Files changed/)).toBeInTheDocument();
    expect(screen.getByText("docs/guide.md")).toBeInTheDocument();
  });

  it("without a target nothing is highlighted or scrolled", () => {
    setup([REVIEW]);
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});

describe("DiffTab: Turn into eval case (AC-63)", () => {
  it("offers the action on a diff finding card, enabled once the finding is decided", () => {
    const open = vi.fn();
    // The diff overlay hides dismissed findings, so an accepted one is the decided case here.
    const accepted = { ...FINDING, accepted_at: "2026-11-21T10:00:00Z" };
    h.usePrReviews.mockReturnValue({ data: [{ ...REVIEW, findings: [accepted] }] });
    render(
      <NextIntlClientProvider locale="en" messages={{ prReview, shell, brief }}>
        <EvalCaseActionProvider openEvalCase={open}>
          <DiffTab prId="pr1" files={FILES} />
        </EvalCaseActionProvider>
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Turn into eval case" }));
    expect(open).toHaveBeenCalledWith(accepted);
  });

  it("keeps it disabled while the finding is undecided", () => {
    h.usePrReviews.mockReturnValue({ data: [REVIEW] });
    render(
      <NextIntlClientProvider locale="en" messages={{ prReview, shell, brief }}>
        <EvalCaseActionProvider openEvalCase={vi.fn()}>
          <DiffTab prId="pr1" files={FILES} />
        </EvalCaseActionProvider>
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("button", { name: "Turn into eval case" })).toBeDisabled();
  });
});
