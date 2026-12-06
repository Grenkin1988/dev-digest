import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { screen, cleanup, fireEvent, within, waitFor } from "@testing-library/react";
import { callsOf, renderApp, stubApi } from "@/test/project-context";

const hoisted = vi.hoisted(() => ({
  repo: { activeRepo: { id: "r1", full_name: "acme/payments-api" } as unknown, notFound: false },
}));
vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({ activeRepo: hoisted.repo.activeRepo, repoId: "r1", reposLoaded: true }),
  useRepoNotFound: () => hoisted.repo.notFound,
}));
// The shell (sidebar, repo switcher) is not what is under test.
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children, crumb }: { children: React.ReactNode; crumb: { label: string }[] }) => (
    <div>
      <div data-testid="crumb">{crumb.map((c) => c.label).join(" / ")}</div>
      {children}
    </div>
  ),
}));

import { ProjectContextView } from "./ProjectContextView";

const d = (path: string, used = { agents: 0, skills: 0 }) => ({
  path,
  type: path.startsWith("specs/") ? "specs" : "docs",
  tokens: 100,
  too_large: false,
  used_by: used,
});
const list = (docs: unknown[], extra: Record<string, unknown> = {}) => ({
  state: "available",
  docs,
  truncated: false,
  total: docs.length,
  search_roots: ["**/{specs,docs}/**/*.md"],
  ...extra,
});
const DOCS = [d("docs/setup.md"), d("docs/arch/layering.md"), d("specs/public-api.md", { agents: 2, skills: 1 })];

beforeEach(() => {
  hoisted.repo = { activeRepo: { id: "r1", full_name: "acme/payments-api" }, notFound: false };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ProjectContextView", () => {
  it("shows the tree, and selecting a doc shows who uses it and its preview (AC-40, AC-41)", async () => {
    stubApi({
      "GET /repos/r1/context": { body: list(DOCS) },
      "GET /repos/r1/context/index": { body: { status: "never", pct: 0 } },
      "GET /repos/r1/context/doc": { body: { path: "specs/public-api.md", content: "# Public API\ntext" } },
    });
    renderApp(<ProjectContextView repoId="r1" />);

    // the repo is named in the breadcrumb now, not in a page heading
    expect(screen.getByTestId("crumb")).toHaveTextContent("acme/payments-api / Project Context");
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
    expect(await screen.findByText("**/{specs,docs}/**/*.md")).toBeInTheDocument();
    const tree = await screen.findByRole("navigation", { name: "Docs" });
    expect(within(tree).getByText("docs/")).toBeInTheDocument();
    expect(within(tree).getByText("arch/")).toBeInTheDocument();
    expect(within(tree).getByText("specs/")).toBeInTheDocument();
    expect(screen.getByText("Select a doc to preview it.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "specs/public-api.md" }));
    expect(await screen.findByTestId("used-by")).toHaveTextContent("Used by 2 agents · 1 skill");
    expect(await screen.findByRole("heading", { name: "Public API" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "specs/public-api.md" })).toHaveAttribute("aria-current", "true");

    fireEvent.click(screen.getByRole("button", { name: "docs/setup.md" }));
    expect(screen.getByTestId("used-by")).toHaveTextContent("Used by 0 agents · 0 skills");
  });

  it("index bar: never, then Refresh starts it and shows Indexing while disabled (AC-41, AC-46, AC-47)", async () => {
    const fetchMock = stubApi({
      "GET /repos/r1/context": { body: list(DOCS) },
      "GET /repos/r1/context/index": { body: { status: "never", pct: 0 } },
      "POST /repos/r1/context/reindex": { status: 202, body: { status: "running", pct: 0 } },
    });
    renderApp(<ProjectContextView repoId="r1" />);
    expect(await screen.findByText("Not indexed yet")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByText("Indexing…")).toBeInTheDocument();
    // while running, further clicks start nothing
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(callsOf(fetchMock).filter((c) => c === "POST /repos/r1/context/reindex")).toHaveLength(1);
  });

  it("index bar: done with counts, age and embeddings off; and a failure message (AC-47)", async () => {
    stubApi({
      "GET /repos/r1/context": { body: list(DOCS) },
      "GET /repos/r1/context/index": {
        body: {
          status: "done",
          pct: 100,
          files_indexed: 37,
          chunks_indexed: 212,
          last_indexed_at: new Date(Date.now() - 3 * 60_000 - 5_000).toISOString(),
          embeddings_off: true,
        },
      },
    });
    renderApp(<ProjectContextView repoId="r1" />);
    await waitFor(() =>
      expect(screen.getByTestId("index-status")).toHaveTextContent(
        "Indexed: 37 files · 212 chunks · last 3 min ago · embeddings off",
      ),
    );
    cleanup();

    stubApi({
      "GET /repos/r1/context": { body: list(DOCS) },
      "GET /repos/r1/context/index": { body: { status: "error", pct: 0, message: "boom" } },
    });
    renderApp(<ProjectContextView repoId="r1" />);
    expect(await screen.findByText("Index failed: boom")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeEnabled();
  });

  it("a refused Refresh says so (AC-47)", async () => {
    stubApi({
      "GET /repos/r1/context": { body: list(DOCS) },
      "GET /repos/r1/context/index": { body: { status: "never", pct: 0 } },
      "POST /repos/r1/context/reindex": { status: 500, body: { error: { code: "x", message: "no" } } },
    });
    renderApp(<ProjectContextView repoId="r1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Refresh" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t start the re-index.");
  });

  it("empty state names the configured roots; not-cloned shows its message (AC-7, AC-48)", async () => {
    stubApi({
      "GET /repos/r1/context": { body: list([]) },
      "GET /repos/r1/context/index": { body: { status: "never", pct: 0 } },
    });
    renderApp(<ProjectContextView repoId="r1" />);
    expect(await screen.findByText("No project docs found under **/{specs,docs}/**/*.md")).toBeInTheDocument();
    cleanup();

    stubApi({
      "GET /repos/r1/context": { body: { state: "not_available", reason: "x" } },
      "GET /repos/r1/context/index": { body: { status: "never", pct: 0 } },
    });
    renderApp(<ProjectContextView repoId="r1" />);
    expect(await screen.findByText("This repository isn’t cloned or synced yet.")).toBeInTheDocument();
    expect(screen.getByText("Not indexed yet")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Docs" })).not.toBeInTheDocument();
  });

  it("notes a truncated list and offers Retry on a load failure", async () => {
    stubApi({
      "GET /repos/r1/context": { body: list(DOCS, { truncated: true, total: 900 }) },
      "GET /repos/r1/context/index": { body: { status: "never", pct: 0 } },
    });
    renderApp(<ProjectContextView repoId="r1" />);
    expect(await screen.findByText("Showing 3 of 900 docs.")).toBeInTheDocument();
    cleanup();

    stubApi({
      "GET /repos/r1/context": { status: 500, body: { error: { code: "x", message: "no" } } },
      "GET /repos/r1/context/index": { body: { status: "never", pct: 0 } },
    });
    renderApp(<ProjectContextView repoId="r1" />);
    expect(await screen.findByText("Couldn’t load project docs")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
  });
});
