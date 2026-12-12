import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord } from "@devdigest/shared";
import messages from "../../../messages/en/prReview.json";
import { FindingCard } from "./FindingCard";
import { EvalCaseActionProvider } from "./eval-case-action";

afterEach(cleanup);

const FINDING: FindingRecord = {
  id: "f1",
  severity: "CRITICAL",
  category: "security",
  title: "Hardcoded Stripe secret key",
  file: "src/config.ts",
  start_line: 11,
  end_line: 11,
  rationale: "A **live** Stripe key is committed in source.",
  suggestion: "Move the key to an environment variable.",
  confidence: 0.95,
  kind: "finding",
  trifecta_components: null,
  evidence: null,
  review_id: "r1",
  accepted_at: null,
  dismissed_at: null,
};

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe("FindingCard (smoke, both themes)", () => {
  (["dark", "light"] as const).forEach((theme) => {
    it(`renders severity + file:line + rationale in ${theme}`, () => {
      renderWithIntl(
        <div data-theme={theme}>
          <FindingCard f={FINDING} defaultExpanded onAction={() => {}} />
        </div>,
      );
      expect(screen.getByText("Hardcoded Stripe secret key")).toBeInTheDocument();
      expect(screen.getByText("src/config.ts:11")).toBeInTheDocument();
      // category label is shown alongside the severity badge
      expect(screen.getByText("security")).toBeInTheDocument();
    });
  });

  it("fires accept/dismiss actions", () => {
    const onAction = vi.fn();
    renderWithIntl(<FindingCard f={FINDING} defaultExpanded onAction={onAction} />);
    fireEvent.click(screen.getByText("Accept"));
    expect(onAction).toHaveBeenCalledWith("accept");
    fireEvent.click(screen.getByText("Dismiss"));
    expect(onAction).toHaveBeenCalledWith("dismiss");
  });
});

describe("FindingCard: Turn into eval case (AC-3, AC-63)", () => {
  const withProvider = (f: FindingRecord, open = vi.fn()) =>
    renderWithIntl(
      <EvalCaseActionProvider openEvalCase={open}>
        <FindingCard f={f} defaultExpanded onAction={() => {}} />
      </EvalCaseActionProvider>,
    );

  it("is disabled with a tooltip while the finding is neither accepted nor dismissed", () => {
    const open = vi.fn();
    withProvider(FINDING, open);
    const btn = screen.getByRole("button", { name: "Turn into eval case" });
    expect(btn).toBeDisabled();
    expect(screen.getByTitle("Accept or dismiss this finding first.")).toBeInTheDocument();
    fireEvent.click(btn);
    expect(open).not.toHaveBeenCalled();
  });

  it.each([
    ["accepted", { accepted_at: "2026-12-01T10:00:00Z" }],
    ["dismissed", { dismissed_at: "2026-12-01T10:00:00Z" }],
  ])("is enabled once the finding is %s and passes the finding to the context", (_label, over) => {
    const open = vi.fn();
    const f = { ...FINDING, ...over };
    withProvider(f, open);
    const btn = screen.getByRole("button", { name: "Turn into eval case" });
    expect(btn).toBeEnabled();
    expect(screen.queryByTitle("Accept or dismiss this finding first.")).toBeNull();
    fireEvent.click(btn);
    expect(open).toHaveBeenCalledWith(f);
  });

  it("is not offered when no screen provides the action", () => {
    renderWithIntl(<FindingCard f={FINDING} defaultExpanded onAction={() => {}} />);
    expect(screen.queryByRole("button", { name: "Turn into eval case" })).toBeNull();
  });
});
