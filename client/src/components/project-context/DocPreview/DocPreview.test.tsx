import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup, fireEvent } from "@testing-library/react";
import { renderApp } from "@/test/project-context";
import { DocPreview } from "./DocPreview";

afterEach(cleanup);

const CONTENT = [
  "# Title",
  "",
  "<b>raw html</b> and <script>alert(1)</script>",
  "",
  "[web](https://example.com/x) [plain](http://example.com) [mail](mailto:a@b.c) [rel](../other.md) [anchor](#top) [js](javascript:alert(1))",
  "",
  "![logo](https://example.com/logo.png)",
].join("\n");

const base = { path: "docs/a.md", isLoading: false, isError: false, onRetry: vi.fn() };

describe("DocPreview (AC-10, AC-11)", () => {
  it("renders raw HTML as text, links only for http(s), and images as inert text", () => {
    const { container } = renderApp(<DocPreview {...base} content={CONTENT} />);

    expect(screen.getByRole("heading", { name: "Title" })).toBeInTheDocument();
    expect(screen.getByText("Preview: docs/a.md")).toBeInTheDocument();
    // raw HTML is shown literally, never as elements
    expect(container.querySelector("b")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
    expect(container).toHaveTextContent("<b>raw html</b>");

    const links = screen.getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["https://example.com/x", "http://example.com"]);
    for (const a of links) expect(a).toHaveAttribute("rel", expect.stringContaining("noopener"));
    // mailto, relative, anchor and javascript: stay as plain text
    for (const label of ["mail", "rel", "anchor", "js"]) {
      expect(screen.getByText(label).closest("a")).toBeNull();
    }
    expect(container.querySelector("img")).toBeNull();
    expect(container).toHaveTextContent("[image: logo]");
  });

  it("bare mode renders the content without the 'Preview: path' caption", () => {
    renderApp(<DocPreview {...base} content="# Only body" bare />);
    expect(screen.getByRole("heading", { name: "Only body" })).toBeInTheDocument();
    expect(screen.queryByText("Preview: docs/a.md")).not.toBeInTheDocument();
  });

  it("shows a skeleton while loading and the failure inside the preview area, with Retry", () => {
    renderApp(<DocPreview {...base} content={undefined} isLoading />);
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
    cleanup();

    const onRetry = vi.fn();
    renderApp(
      <DocPreview {...base} content={undefined} isError errorMessage="Doc is too large to preview" onRetry={onRetry} />,
    );
    expect(screen.getByText("Couldn’t load this doc")).toBeInTheDocument();
    expect(screen.getByText("Doc is too large to preview")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
