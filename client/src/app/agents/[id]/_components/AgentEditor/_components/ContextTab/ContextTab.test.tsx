import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import type { Agent, AttachedDoc, ProjectDoc } from "@devdigest/shared";
import { callsOf, renderApp, stubApi } from "@/test/project-context";

const hoisted = vi.hoisted(() => ({
  repo: { repoId: "r1" as string | null, activeRepo: { id: "r1", full_name: "acme/payments-api" } as unknown, reposLoaded: true },
  push: vi.fn(),
}));
vi.mock("@/lib/repo-context", () => ({ useActiveRepo: () => hoisted.repo }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: hoisted.push }) }));

import { ContextTab } from "./ContextTab";

const AGENT = { id: "ag1", name: "Sec" } as Agent;

const doc = (path: string, tokens = 100, over: Partial<ProjectDoc> = {}): ProjectDoc => ({
  path,
  type: path.startsWith("specs/") ? "specs" : "docs",
  tokens,
  too_large: false,
  used_by: { agents: 0, skills: 0 },
  ...over,
});
const att = (path: string, tokens = 100, over: Partial<AttachedDoc> = {}): AttachedDoc => ({
  path,
  missing: false,
  type: path.startsWith("specs/") ? "specs" : "docs",
  tokens,
  too_large: false,
  ...over,
});
const available = (docs: ProjectDoc[]) => ({
  state: "available" as const,
  docs,
  truncated: false,
  total: docs.length,
  search_roots: ["**/{specs,docs}/**/*.md"],
});

beforeEach(() => {
  hoisted.repo = { repoId: "r1", activeRepo: { id: "r1", full_name: "acme/payments-api" }, reposLoaded: true };
  hoisted.push.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const DOCS = [doc("docs/a.md", 1240), doc("docs/b.md", 610), doc("specs/c.md", 300)];

describe("agent ContextTab", () => {
  it("shows the badge, inherited docs, the token footer and the untrusted note (AC-17, AC-21, AC-22)", async () => {
    stubApi({
      "GET /repos/r1/context": { body: available(DOCS) },
      "GET /agents/ag1/repos/r1/context": {
        body: {
          state: "available",
          attached: [att("docs/a.md", 1240), att("docs/b.md", 610)],
          inherited: [{ skill_id: "s1", skill_name: "Breaking change", docs: [att("specs/c.md", 300), att("docs/a.md", 1240)] }],
        },
      },
    });
    renderApp(<ContextTab agent={AGENT} />);

    expect(await screen.findByText("2 of 3 attached")).toBeInTheDocument();
    expect(screen.getByText("repo: acme/payments-api")).toBeInTheDocument();
    const inherited = screen.getAllByTestId("inherited-doc");
    expect(inherited[0]).toHaveTextContent("c.md");
    expect(inherited[0]).toHaveTextContent("from: Breaking change");
    // a1240 + b610 + inherited c300; the duplicate a.md counts once
    const footer = screen.getByTestId("context-budget");
    expect(footer).toHaveTextContent("≈ 2,150 / 8,000 tokens");
    expect(footer).toHaveAttribute("data-over", "false");
    expect(screen.getByText("Injected as an untrusted block (## Project context) into every run.")).toBeInTheDocument();
    expect(screen.queryByText(/Over budget/)).not.toBeInTheDocument();
  });

  it("switches to the warning state above 8,000 tokens (AC-22)", async () => {
    stubApi({
      "GET /repos/r1/context": { body: available([doc("docs/a.md", 5000), doc("docs/b.md", 3500)]) },
      "GET /agents/ag1/repos/r1/context": {
        body: { state: "available", attached: [att("docs/a.md", 5000), att("docs/b.md", 3500)], inherited: [] },
      },
    });
    renderApp(<ContextTab agent={AGENT} />);
    const footer = await screen.findByTestId("context-budget");
    expect(footer).toHaveTextContent("≈ 8,500 / 8,000 tokens");
    expect(footer).toHaveAttribute("data-over", "true");
    expect(screen.getByText(/Over budget: docs past 8,000 tokens are skipped\./)).toBeInTheDocument();
  });

  it("shows the not-cloned message and no doc rows (AC-7, AC-60)", async () => {
    stubApi({
      "GET /repos/r1/context": { body: { state: "not_available", reason: "x" } },
      "GET /agents/ag1/repos/r1/context": { body: { state: "not_available", attached: [], inherited: [] } },
    });
    renderApp(<ContextTab agent={AGENT} />);
    expect(await screen.findByText("This repository isn’t cloned or synced yet.")).toBeInTheDocument();
    expect(screen.queryByTestId("context-doc-row")).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("with no repository offers 'Add a repository' that goes to onboarding (AC-26)", () => {
    hoisted.repo = { repoId: null, activeRepo: null, reposLoaded: true };
    stubApi({});
    renderApp(<ContextTab agent={AGENT} />);
    expect(screen.getByText("No repository yet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add a repository" }));
    expect(hoisted.push).toHaveBeenCalledWith("/onboarding");
  });

  it("an attach is saved, appended at the end, and survives a reload (AC-18, AC-60)", async () => {
    let stored: string[] = ["docs/a.md"];
    const put = vi.fn();
    stubApi({
      "GET /repos/r1/context": { body: available(DOCS) },
      "GET /agents/ag1/repos/r1/context": () => ({
        body: { state: "available", attached: stored.map((p) => att(p)), inherited: [] },
      }),
      "PUT /agents/ag1/repos/r1/context": (_u, init) => {
        stored = (JSON.parse(String(init?.body)) as { paths: string[] }).paths;
        put(stored);
        return { body: { state: "available", attached: stored.map((p) => att(p)), inherited: [] } };
      },
    });
    const first = renderApp(<ContextTab agent={AGENT} />);
    const box = await screen.findByRole("checkbox", { name: "specs/c.md" });
    expect(box).not.toBeChecked();
    fireEvent.click(box);
    await waitFor(() => expect(put).toHaveBeenCalledWith(["docs/a.md", "specs/c.md"]));
    await waitFor(() => expect(screen.getByText("2 of 3 attached")).toBeInTheDocument());

    // reload: a fresh query client reads the persisted list back
    first.unmount();
    renderApp(<ContextTab agent={AGENT} />);
    expect(await screen.findByText("2 of 3 attached")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "specs/c.md" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "docs/b.md" })).not.toBeChecked();
  });

  it("rolls back a refused save, names the offending paths, and keeps the typed filter (AC-20)", async () => {
    stubApi({
      "GET /repos/r1/context": { body: available(DOCS) },
      "GET /agents/ag1/repos/r1/context": {
        body: { state: "available", attached: [att("docs/a.md")], inherited: [] },
      },
      "PUT /agents/ag1/repos/r1/context": {
        status: 400,
        body: { error: { code: "invalid_doc_paths", message: "Some paths cannot be attached", details: { paths: ["docs/b.md"] } } },
      },
    });
    renderApp(<ContextTab agent={AGENT} />);
    const filter = await screen.findByRole("textbox", { name: "Filter docs…" });
    fireEvent.change(filter, { target: { value: "docs" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "docs/b.md" }));

    expect(await screen.findByText("Couldn’t save: docs/b.md")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("checkbox", { name: "docs/b.md" })).not.toBeChecked());
    expect(screen.getByRole("checkbox", { name: "docs/a.md" })).toBeChecked();
    expect(screen.getByRole("textbox", { name: "Filter docs…" })).toHaveValue("docs");
  });

  it("filters on the server only when the list was cut at the cap (AC-62)", async () => {
    const fetchMock = stubApi({
      "GET /repos/r1/context": (url) =>
        url.searchParams.get("q")
          ? { body: { ...available([doc("docs/deep/needle.md")]), total: 1 } }
          : { body: { ...available(DOCS), truncated: true, total: 900 } },
      "GET /agents/ag1/repos/r1/context": { body: { state: "available", attached: [], inherited: [] } },
    });
    renderApp(<ContextTab agent={AGENT} />);
    expect(await screen.findByText(/List truncated at 500 of 900 docs/)).toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "Filter docs…" }), { target: { value: "needle" } });
    expect(await screen.findByRole("checkbox", { name: "docs/deep/needle.md" })).toBeInTheDocument();
    expect(callsOf(fetchMock)).toContain("GET /repos/r1/context?q=needle");

    // and a complete list never sends q
    cleanup();
    const complete = stubApi({
      "GET /repos/r1/context": { body: available(DOCS) },
      "GET /agents/ag1/repos/r1/context": { body: { state: "available", attached: [], inherited: [] } },
    });
    renderApp(<ContextTab agent={AGENT} />);
    fireEvent.change(await screen.findByRole("textbox", { name: "Filter docs…" }), { target: { value: "specs" } });
    expect(await screen.findAllByTestId("context-doc-row")).toHaveLength(1);
    expect(callsOf(complete).filter((c) => c.includes("q="))).toEqual([]);
  });

  it("Preview loads the doc and renders it under the list; a failure shows inside the preview (AC-10, AC-11)", async () => {
    stubApi({
      "GET /repos/r1/context": { body: available(DOCS) },
      "GET /agents/ag1/repos/r1/context": { body: { state: "available", attached: [], inherited: [] } },
      "GET /repos/r1/context/doc": (url) =>
        url.searchParams.get("path") === "docs/a.md"
          ? { body: { path: "docs/a.md", content: "# Hello preview" } }
          : { status: 413, body: { error: { code: "doc_too_large", message: "Doc is too large to preview" } } },
    });
    renderApp(<ContextTab agent={AGENT} />);
    fireEvent.click(await screen.findByRole("button", { name: "Preview docs/a.md" }));
    expect(await screen.findByRole("heading", { name: "Hello preview" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Preview docs/b.md" }));
    expect(await screen.findByText("Doc is too large to preview")).toBeInTheDocument();
    expect(screen.getByText("Preview: docs/b.md")).toBeInTheDocument();
  });
});
