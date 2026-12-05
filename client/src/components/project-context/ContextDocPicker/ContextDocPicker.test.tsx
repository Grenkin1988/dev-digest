import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup, fireEvent, within } from "@testing-library/react";
import type { AttachedDoc, ProjectDoc, ProjectDocList } from "@devdigest/shared";
import { renderApp } from "@/test/project-context";
import { ContextDocPicker, type DocPickerSource } from "./ContextDocPicker";

afterEach(cleanup);

const doc = (path: string, over: Partial<ProjectDoc> = {}): ProjectDoc => ({
  path,
  type: path.startsWith("specs/") ? "specs" : "docs",
  tokens: 100,
  too_large: false,
  used_by: { agents: 0, skills: 0 },
  ...over,
});
const att = (path: string, over: Partial<AttachedDoc> = {}): AttachedDoc => ({
  path,
  missing: false,
  type: "docs",
  tokens: 100,
  too_large: false,
  ...over,
});
const list = (docs: ProjectDoc[], extra: { truncated?: boolean; total?: number } = {}): ProjectDocList => ({
  state: "available",
  docs,
  truncated: extra.truncated ?? false,
  total: extra.total ?? docs.length,
  search_roots: ["**/{specs,docs}/**/*.md"],
});
const source = (data: ProjectDocList | undefined, over: Partial<DocPickerSource> = {}): DocPickerSource => ({
  data,
  isLoading: false,
  isError: false,
  onRetry: vi.fn(),
  serverFiltered: false,
  ...over,
});

const DOCS = [doc("docs/a.md"), doc("docs/b.md"), doc("specs/c.md"), doc("docs/huge.md", { too_large: true, tokens: 30000 })];

/** Owns the filter text and preview path the way the tabs do, so typing and Preview work. */
function Harness({
  attached = [],
  onSave = vi.fn(),
  src,
  onPreviewChange,
  children,
}: {
  attached?: AttachedDoc[];
  onSave?: (p: string[]) => void;
  src: DocPickerSource;
  onPreviewChange?: (p: string | null) => void;
  children?: React.ReactNode;
}) {
  const [q, setQ] = React.useState("");
  const [previewPath, setPreviewPath] = React.useState<string | null>(null);
  return (
    <ContextDocPicker
      attached={attached}
      onSave={onSave}
      source={src}
      q={q}
      onQChange={setQ}
      previewPath={previewPath}
      onPreviewChange={(p) => {
        onPreviewChange?.(p);
        setPreviewPath(p);
      }}
    >
      {children}
    </ContextDocPicker>
  );
}

describe("ContextDocPicker (presentational)", () => {
  it("renders one named row per doc; ticking appends, unticking detaches, too-large is disabled (AC-6, AC-18, AC-25)", () => {
    const onSave = vi.fn();
    renderApp(<Harness src={source(list(DOCS))} attached={[att("specs/c.md")]} onSave={onSave} />);

    expect(screen.getAllByTestId("context-doc-row")).toHaveLength(4);
    // attached first, then the rest by path
    expect(screen.getAllByTestId("context-doc-row").map((r) => within(r).getByRole("checkbox").getAttribute("aria-label"))).toEqual([
      "specs/c.md",
      "docs/a.md",
      "docs/b.md",
      "docs/huge.md",
    ]);
    expect(screen.getByRole("checkbox", { name: "docs/huge.md" })).toBeDisabled();
    expect(screen.getByText("too large")).toBeInTheDocument();
    expect(screen.getAllByText("≈ 100 tokens")).toHaveLength(3);

    fireEvent.click(screen.getByRole("checkbox", { name: "docs/b.md" }));
    expect(onSave).toHaveBeenLastCalledWith(["specs/c.md", "docs/b.md"]);
    fireEvent.click(screen.getByRole("checkbox", { name: "specs/c.md" }));
    expect(onSave).toHaveBeenLastCalledWith([]);
  });

  it("ArrowDown on a handle saves the new order and announces it (AC-19)", () => {
    const onSave = vi.fn();
    renderApp(<Harness src={source(list(DOCS))} attached={[att("docs/a.md"), att("docs/b.md")]} onSave={onSave} />);

    fireEvent.keyDown(screen.getByRole("button", { name: "Reorder docs/a.md" }), { key: "ArrowDown" });
    expect(onSave).toHaveBeenCalledWith(["docs/b.md", "docs/a.md"]);
    expect(screen.getByText("a.md moved to position 2 of 2")).toHaveAttribute("aria-live", "polite");

    // the last row cannot move further down: no save
    onSave.mockClear();
    fireEvent.keyDown(screen.getByRole("button", { name: "Reorder docs/b.md" }), { key: "ArrowDown" });
    expect(onSave).not.toHaveBeenCalled();
    // an unattached row has no usable handle
    expect(screen.getByTitle("Reorder specs/c.md")).toBeDisabled();
  });

  it("a missing doc is flagged at the top and Detach removes only it (AC-24)", () => {
    const onSave = vi.fn();
    renderApp(
      <Harness
        src={source(list(DOCS))}
        attached={[att("docs/a.md"), att("specs/old.md", { missing: true, tokens: undefined })]}
        onSave={onSave}
      />,
    );
    const rows = screen.getAllByTestId("context-doc-row");
    expect(within(rows[0]!).getByText("specs/old.md")).toBeInTheDocument();
    expect(within(rows[0]!).getByText("missing")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Detach specs/old.md" }));
    expect(onSave).toHaveBeenCalledWith(["docs/a.md"]);
  });

  it("filters typed text locally when the list is complete", () => {
    renderApp(<Harness src={source(list(DOCS))} />);
    const box = screen.getByRole("textbox", { name: "Filter docs…" });
    fireEvent.change(box, { target: { value: "SPECS" } });
    expect(screen.getAllByTestId("context-doc-row")).toHaveLength(1);
    fireEvent.change(box, { target: { value: "zzz" } });
    expect(screen.getByText("No docs match.")).toBeInTheDocument();
  });

  it("with a server-filtered list it shows the server's docs and matches only attached rows locally; says the list is cut (AC-62)", () => {
    // The server already narrowed to "needle"; the unrelated local row must not be filtered out again.
    renderApp(
      <Harness
        src={source(list([doc("docs/deep/needle.md")], { truncated: true, total: 900 }), { serverFiltered: true })}
        attached={[att("docs/mine.md")]}
      />,
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Filter docs…" }), { target: { value: "needle" } });
    expect(screen.getByRole("checkbox", { name: "docs/deep/needle.md" })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "docs/mine.md" })).not.toBeInTheDocument();
    expect(screen.getByText(/List truncated at 500 of 900 docs/)).toBeInTheDocument();
  });

  it("loading shows no rows; an error offers Retry and calls onRetry", () => {
    renderApp(<Harness src={source(undefined, { isLoading: true })} />);
    expect(screen.queryByTestId("context-doc-row")).not.toBeInTheDocument();
    cleanup();

    const onRetry = vi.fn();
    renderApp(<Harness src={source(undefined, { isError: true, onRetry })} />);
    expect(screen.getByText("Couldn’t load project docs")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("shows the not-cloned message and the empty state with the configured roots (AC-7)", () => {
    renderApp(<Harness src={source({ state: "not_available", reason: "x" })} />);
    expect(screen.getByText("This repository isn’t cloned or synced yet.")).toBeInTheDocument();
    expect(screen.queryByTestId("context-doc-row")).not.toBeInTheDocument();
    cleanup();

    renderApp(<Harness src={source(list([]))} />);
    expect(screen.getByText("No project docs found under **/{specs,docs}/**/*.md")).toBeInTheDocument();
  });

  it("Preview toggles the preview path and renders the caller's preview only while one is chosen", () => {
    const onPreviewChange = vi.fn();
    renderApp(
      <Harness src={source(list(DOCS))} onPreviewChange={onPreviewChange}>
        <div>PREVIEW-SLOT</div>
      </Harness>,
    );
    expect(screen.queryByText("PREVIEW-SLOT")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Preview docs/a.md" }));
    expect(onPreviewChange).toHaveBeenLastCalledWith("docs/a.md");
    expect(screen.getByText("PREVIEW-SLOT")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Preview docs/a.md" }));
    expect(onPreviewChange).toHaveBeenLastCalledWith(null);
    expect(screen.queryByText("PREVIEW-SLOT")).not.toBeInTheDocument();
  });
});
