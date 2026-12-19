/* AC-4 / Q7: a toast that carries an action link stays 8 s; a plain toast closes at 4 s. */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { ToastProvider, useToast } from "./toast";

function Trigger({ withAction }: { withAction: boolean }) {
  const { toast } = useToast();
  return (
    <button
      onClick={() =>
        withAction
          ? toast("2 agents started", "info", { href: "/repos/r1/multi-agent?run=m1", label: "Open multi-agent view" })
          : toast("Plain message", "info")
      }
    >
      go
    </button>
  );
}

function setup(withAction: boolean) {
  render(
    <ToastProvider>
      <Trigger withAction={withAction} />
    </ToastProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "go" }));
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("ToastProvider action link", () => {
  it("renders the action as a link to its href", () => {
    setup(true);
    // Expected: the toast shows a link with the label pointing at the multi-agent run.
    const link = screen.getByRole("link", { name: "Open multi-agent view" });
    expect(link.getAttribute("href")).toBe("/repos/r1/multi-agent?run=m1");
  });

  it("keeps a toast with an action for 8 s, then removes it", () => {
    setup(true);
    // Expected: still visible just before 8 s (a plain toast would be gone at 4 s).
    act(() => {
      vi.advanceTimersByTime(7999);
    });
    expect(screen.queryByText("2 agents started")).not.toBeNull();
    // Expected: gone once 8 s have passed.
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByText("2 agents started")).toBeNull();
  });

  it("closes a plain toast at 4 s and renders no link", () => {
    setup(false);
    // Expected: no action link on a plain toast.
    expect(screen.queryByRole("link")).toBeNull();
    // Expected: still visible just before 4 s.
    act(() => {
      vi.advanceTimersByTime(3999);
    });
    expect(screen.queryByText("Plain message")).not.toBeNull();
    // Expected: gone at 4 s.
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByText("Plain message")).toBeNull();
  });
});
