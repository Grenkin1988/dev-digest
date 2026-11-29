import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord, PrFile, SmartDiffGroup } from "@devdigest/shared";
import prReview from "../../../../messages/en/prReview.json";
import shell from "../../../../messages/en/shell.json";
import { DiffViewer } from "./DiffViewer";
import type { DiffFindingApi } from "../smart-diff";

afterEach(cleanup);

const PATCH = "@@ -10,2 +10,3 @@\n const a = 1;\n+const window = 2;\n const z = 3;";

const FILES: PrFile[] = [
  { path: "src/config.ts", additions: 1, deletions: 0, patch: PATCH },
  { path: "src/other.ts", additions: 1, deletions: 0, patch: PATCH },
  { path: "docs/guide.md", additions: 1, deletions: 0, patch: "@@ -1 +1,2 @@\n a\n+docs-line" },
  { path: "pnpm-lock.yaml", additions: 1, deletions: 0, patch: "@@ -1 +1,2 @@\n a\n+lock-line" },
];

const entry = (path: string) => ({ path, additions: 1, deletions: 0, finding_lines: [] as number[] });
const GROUPS: SmartDiffGroup[] = [
  { role: "core", files: [entry("src/config.ts"), entry("src/other.ts")] },
  { role: "docs", files: [entry("docs/guide.md")] },
  { role: "boilerplate", files: [entry("pnpm-lock.yaml")] },
];

function finding(over: Partial<FindingRecord> & Pick<FindingRecord, "id">): FindingRecord {
  return {
    severity: "CRITICAL",
    category: "security",
    title: `Title ${over.id}`,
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
    ...over,
  };
}

function api(findings: FindingRecord[], over: Partial<DiffFindingApi> = {}): DiffFindingApi {
  return { findings, show: true, onAction: vi.fn(), ...over };
}

function renderViewer(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview, shell }}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe("DiffViewer grouped by role", () => {
  it("renders group headers in server order; docs and boilerplate start collapsed and expand on click", () => {
    renderViewer(<DiffViewer files={FILES} groups={GROUPS} />);
    const headers = screen
      .getAllByRole("button")
      .filter((b) => /Core logic|Docs & specs|Boilerplate/.test(b.textContent ?? ""))
      .map((b) => b.textContent ?? "");
    expect(headers[0]).toContain("Core logic");
    expect(headers[1]).toContain("Docs & specs");
    expect(headers[2]).toContain("Boilerplate");

    // core open, docs / boilerplate collapsed
    expect(screen.getByText("src/config.ts")).toBeInTheDocument();
    expect(screen.queryByText("docs/guide.md")).not.toBeInTheDocument();
    expect(screen.queryByText("pnpm-lock.yaml")).not.toBeInTheDocument();
    const docsHeader = screen.getByRole("button", { name: /Docs & specs/ });
    expect(docsHeader).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(docsHeader);
    expect(docsHeader).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("docs/guide.md")).toBeInTheDocument();
  });

  it("shows the findings-file counter only for groups with findings", () => {
    renderViewer(<DiffViewer files={FILES} groups={GROUPS} findings={api([finding({ id: "f1" })])} />);
    expect(screen.getByLabelText("1 file with findings")).toBeInTheDocument();
    expect(screen.queryAllByLabelText(/with findings/)).toHaveLength(1);
  });

  it("marks the file with a dot, labels the anchored line and shows the card; Accept calls onAction", () => {
    const f = finding({ id: "f1", title: "Untrusted window header" });
    const findings = api([f]);
    renderViewer(<DiffViewer files={FILES} groups={GROUPS} findings={findings} />);

    expect(screen.getAllByRole("img", { name: "Has review findings" })).toHaveLength(1);
    expect(screen.getByText("blocker")).toBeInTheDocument();
    expect(screen.getByText("Untrusted window header")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Accept/ }));
    expect(findings.onAction).toHaveBeenCalledWith(f, "accept");
  });

  it("hides the card but keeps the label when show is false", () => {
    renderViewer(
      <DiffViewer files={FILES} groups={GROUPS} findings={api([finding({ id: "f1" })], { show: false })} />,
    );
    expect(screen.queryByText("Title f1")).not.toBeInTheDocument();
    expect(screen.getByText("blocker")).toBeInTheDocument();
  });

  it("puts a finding whose line is not in the patch into the not-on-diff-line block", () => {
    renderViewer(
      <DiffViewer
        files={FILES}
        groups={GROUPS}
        findings={api([finding({ id: "far", start_line: 500, title: "Far away" })])}
      />,
    );
    expect(screen.getByText("1 finding not on a diff line")).toBeInTheDocument();
    expect(screen.getByText("Far away")).toBeInTheDocument();
    expect(screen.queryByText("blocker")).not.toBeInTheDocument();
  });

  it("lists a finding on a file missing from the diff after the groups, with Accept wired", () => {
    const onAction = vi.fn();
    renderViewer(
      <DiffViewer
        files={FILES}
        groups={GROUPS}
        findings={api(
          [finding({ id: "gone", file: "server/src/vendor/shared/contracts/brief.ts", title: "Off the list" })],
          { onAction },
        )}
      />,
    );
    const block = screen.getByText("1 finding on files not shown in this diff").parentElement!;
    expect(within(block).getByText("Off the list")).toBeInTheDocument();
    expect(within(block).getByText(/server\/src\/vendor\/shared\/contracts\/brief\.ts/)).toBeInTheDocument();
    fireEvent.click(within(block).getByRole("button", { name: /Accept/ }));
    expect(onAction).toHaveBeenCalledWith(expect.objectContaining({ id: "gone" }), "accept");
  });

  it("hides the missing-file block when show is false", () => {
    renderViewer(
      <DiffViewer
        files={FILES}
        groups={GROUPS}
        findings={api([finding({ id: "gone", file: "nowhere.ts", title: "Off the list" })], { show: false })}
      />,
    );
    expect(screen.queryByText("Off the list")).not.toBeInTheDocument();
  });

  it("keeps the file dot distinct from the comment counter", () => {
    renderViewer(
      <DiffViewer
        files={[FILES[0]!]}
        commenting={{
          comments: [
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
            {
              id: 2,
              path: "src/config.ts",
              line: 11,
              original_line: 11,
              side: "RIGHT",
              body: "Reply",
              user: "octocat",
              created_at: "2026-11-20T11:00:00Z",
              html_url: "https://github.com/o/r/pull/1#c2",
              in_reply_to_id: 1,
              is_outdated: false,
            },
          ],
          canComment: false,
          showComments: true,
          posting: false,
          onSubmit: vi.fn(),
        }}
        findings={api([finding({ id: "f1" })])}
      />,
    );
    const header = screen.getByText("src/config.ts").closest("button")!;
    const dot = within(header).getByRole("img", { name: "Has review findings" });
    expect(dot).toBeInTheDocument();
    // comment counter: separate element showing 2 (the file's comment count)
    const counter = within(header).getByText("2");
    expect(counter).toBeInTheDocument();
    expect(counter).not.toBe(dot);
    expect(counter.contains(dot)).toBe(false);
    expect(dot.contains(counter)).toBe(false);
  });
});

describe("DiffViewer flat (no groups)", () => {
  it("renders files in the given order without group headers", () => {
    renderViewer(<DiffViewer files={FILES} />);
    expect(screen.getByText("src/config.ts")).toBeInTheDocument();
    expect(screen.queryByText("Core logic")).not.toBeInTheDocument();
  });

  it("still lists findings on files missing from the diff", () => {
    renderViewer(
      <DiffViewer files={FILES} findings={api([finding({ id: "gone", file: "nowhere.ts", title: "Off the list" })])} />,
    );
    expect(screen.getByText("1 finding on files not shown in this diff")).toBeInTheDocument();
    expect(screen.getByText("Off the list")).toBeInTheDocument();
  });
});
