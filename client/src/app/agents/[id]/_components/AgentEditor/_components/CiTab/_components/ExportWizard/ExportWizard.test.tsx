import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Agent, CiExport } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import ciMessages from "../../../../../../../../../../messages/en/ci.json";

const h = vi.hoisted(() => ({
  exportMutate: vi.fn(),
  installMutate: vi.fn(),
}));

vi.mock("@/lib/hooks/ci", () => ({
  useExportCiFiles: () => ({ mutate: h.exportMutate, isPending: false }),
  useInstallCi: () => ({ mutate: h.installMutate, isPending: false }),
}));

import { ExportWizard } from "./ExportWizard";

const AGENT = { id: "ag1", name: "Sec", version: 2 } as Agent;
const WORKFLOW_PATH = ".github/workflows/devdigest-review.yml";

function response(reopened: boolean): CiExport {
  return {
    installation: null,
    pr_url: null,
    files: [
      { path: ".devdigest/agents/sec.yaml", contents: "name: Sec\n", editable: false },
      { path: ".devdigest/runner/index.js", contents: "SECRET_RUNNER_BODY", editable: false },
      { path: WORKFLOW_PATH, contents: reopened ? "types: [opened, synchronize, reopened]" : "types: [opened, synchronize]", editable: true },
    ],
  };
}

beforeEach(() => {
  h.exportMutate.mockReset();
  h.installMutate.mockReset();
  h.exportMutate.mockImplementation((vars: { body: { triggers?: string[] } }, opts?: { onSuccess?: (d: CiExport) => void }) => {
    opts?.onSuccess?.(response(vars.body.triggers?.includes("reopened") ?? false));
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderWizard(onClose = vi.fn()) {
  render(
    <NextIntlClientProvider locale="en" messages={{ ci: ciMessages }}>
      <ExportWizard agent={AGENT} onClose={onClose} />
    </NextIntlClientProvider>,
  );
  return onClose;
}

const next = () => fireEvent.click(screen.getByRole("button", { name: "Continue" }));
const toConfigure = () => {
  next();
  next();
};
const toInstall = () => {
  toConfigure();
  next();
};

describe("ExportWizard", () => {
  it("starts on Target: GitHub Actions selected, the other three disabled as coming soon (AC-6)", () => {
    renderWizard();
    expect(screen.getByRole("radio", { name: /GitHub Actions/ })).toBeChecked();
    for (const name of [/CircleCI/, /Jenkins/, /Generic CLI/]) {
      const r = screen.getByRole("radio", { name });
      expect(r).toBeDisabled();
      expect(r).toHaveAttribute("aria-disabled", "true");
    }
    expect(screen.getAllByText("coming soon")).toHaveLength(3);
  });

  it("Preview lists the files, shows the runner by name only and edits only the workflow (AC-7)", () => {
    renderWizard();
    next();
    expect(h.exportMutate).toHaveBeenCalledTimes(1);
    expect(h.exportMutate.mock.calls[0]![0]).toMatchObject({ agentId: "ag1", body: { action: "files", target: "gha" } });
    expect(screen.getByRole("button", { name: ".devdigest/agents/sec.yaml" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: ".devdigest/runner/index.js" }));
    expect(screen.queryByText("SECRET_RUNNER_BODY")).not.toBeInTheDocument();
    expect(screen.getByText(ciMessages.exportWizard.runnerNote)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: WORKFLOW_PATH }));
    expect(screen.getByRole("textbox", { name: "Workflow file contents" })).toHaveValue("types: [opened, synchronize]");
    fireEvent.click(screen.getByRole("button", { name: ".devdigest/agents/sec.yaml" }));
    expect(screen.queryByRole("textbox", { name: "Workflow file contents" })).not.toBeInTheDocument();
  });

  it("Configure regenerates the workflow until it is hand-edited (AC-9)", () => {
    renderWizard();
    toConfigure();
    expect(h.exportMutate).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("checkbox", { name: "Pull request reopened" }));
    expect(h.exportMutate).toHaveBeenCalledTimes(2);
    expect(h.exportMutate.mock.calls[1]![0].body.triggers).toEqual(["opened", "synchronize", "reopened"]);

    // edit the workflow in Preview, then change Configure again
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("button", { name: WORKFLOW_PATH }));
    fireEvent.change(screen.getByRole("textbox", { name: "Workflow file contents" }), { target: { value: "hand edited" } });
    next();
    fireEvent.click(screen.getByRole("checkbox", { name: "Pull request reopened" }));
    expect(h.exportMutate).toHaveBeenCalledTimes(2);
  });

  it("Install is disabled until the repo is owner/name and sends open_pr with the repo (AC-15)", () => {
    h.installMutate.mockImplementation((_v: unknown, opts?: { onSuccess?: (d: CiExport) => void }) => {
      opts?.onSuccess?.({ ...response(false), pr_url: "https://github.com/acme/x/pull/3" });
    });
    renderWizard();
    toInstall();
    const install = screen.getByRole("button", { name: "Install" });
    expect(install).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox", { name: "Target repository" }), { target: { value: "acme/x" } });
    expect(install).toBeEnabled();
    fireEvent.click(install);
    expect(h.installMutate.mock.calls[0]![0]).toMatchObject({
      agentId: "ag1",
      body: { target: "gha", action: "open_pr", repo: "acme/x", post_as: "github_review" },
    });
    expect(screen.getByRole("link", { name: "View pull request" })).toHaveAttribute("href", "https://github.com/acme/x/pull/3");
  });

  it("shows the named error for ci_repo_conflict and keeps the wizard state (AC-10, AC-18)", () => {
    h.installMutate.mockImplementation((_v: unknown, opts?: { onError?: (e: unknown) => void }) => {
      opts?.onError?.(new ApiError("conflict", 409, "ci_repo_conflict"));
    });
    renderWizard();
    toInstall();
    fireEvent.change(screen.getByRole("textbox", { name: "Target repository" }), { target: { value: "acme/x" } });
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    expect(screen.getByRole("alert")).toHaveTextContent(ciMessages.exportWizard.errors.ci_repo_conflict);
    expect(screen.getByRole("textbox", { name: "Target repository" })).toHaveValue("acme/x");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("textbox", { name: "Target repository" })).toHaveValue("acme/x");
  });

  it("falls back to the generic message for an unknown error code", () => {
    h.installMutate.mockImplementation((_v: unknown, opts?: { onError?: (e: unknown) => void }) => {
      opts?.onError?.(new ApiError("boom", 502, "external_service_error"));
    });
    renderWizard();
    toInstall();
    fireEvent.change(screen.getByRole("textbox", { name: "Target repository" }), { target: { value: "acme/x" } });
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    expect(screen.getByRole("alert")).toHaveTextContent(ciMessages.exportWizard.errors.generic);
  });

  it("the zip option downloads a zip and never calls open_pr (AC-19)", () => {
    const createObjectURL = vi.fn(() => "blob:x");
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    renderWizard();
    toInstall();
    fireEvent.click(screen.getByRole("radio", { name: "Copy files as a zip" }));
    fireEvent.click(screen.getByRole("button", { name: "Download zip" }));
    expect(h.installMutate).not.toHaveBeenCalled();
    expect(h.exportMutate.mock.calls.at(-1)![0].body.action).toBe("files");
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
    click.mockRestore();
  });

  it("the zip includes the workflow as currently edited (AC-19)", () => {
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:x"), revokeObjectURL: vi.fn() }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    renderWizard();
    next();
    fireEvent.click(screen.getByRole("button", { name: WORKFLOW_PATH }));
    fireEvent.change(screen.getByRole("textbox", { name: "Workflow file contents" }), { target: { value: "hand edited" } });
    next();
    next();
    fireEvent.click(screen.getByRole("radio", { name: "Copy files as a zip" }));
    fireEvent.click(screen.getByRole("button", { name: "Download zip" }));
    const body = h.exportMutate.mock.calls.at(-1)![0].body;
    expect(body.action).toBe("files");
    expect(body.workflow).toBe("hand edited");
    click.mockRestore();
  });
});
