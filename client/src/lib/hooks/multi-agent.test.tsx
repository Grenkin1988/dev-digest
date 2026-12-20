/* Multi-agent client foundation: finding actions refresh the multi-run cache
   (AC-33), and useRunEvents can run quietly and report each closing stream
   (AC-35, AC-36). fetch and EventSource are the only fakes. */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import React from "react";
import { renderHook, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { notify } from "../toast";
import { useFindingAction, useRunEvents } from "./reviews";
import { useMultiRun } from "./multi-agent";

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  private listeners = new Map<string, (ev: MessageEvent) => void>();
  constructor(public url: string) {
    FakeEventSource.instances.push(this);
  }
  addEventListener(kind: string, cb: (ev: MessageEvent) => void) {
    this.listeners.set(kind, cb);
  }
  close() {
    this.closed = true;
  }
  emit(kind: string, data: unknown) {
    this.listeners.get(kind)?.({ data: JSON.stringify(data) } as MessageEvent);
  }
}

function wrapperFor(qc: QueryClient) {
  const Wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return Wrapper;
}

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("useFindingAction", () => {
  it("invalidates the multi-run prefix so Columns, Tabs and conflicts refresh", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ finding: {} }), { status: 200 })),
    );
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const spy = vi.spyOn(qc, "invalidateQueries");
    const { result } = renderHook(() => useFindingAction(), { wrapper: wrapperFor(qc) });

    await act(async () => {
      await result.current.mutateAsync({ findingId: "f1", action: "dismiss", prId: "pr1" });
    });

    const keys = spy.mock.calls.map(([arg]) => arg?.queryKey);
    // Expected: the multi-run prefix is invalidated alongside the PR reviews.
    expect(keys).toEqual(expect.arrayContaining([["multi-run"], ["reviews", "pr1"]]));
  });
});

describe("useRunEvents options", () => {
  it("raises an error toast by default (PR Detail unchanged)", () => {
    const err = vi.spyOn(notify, "error").mockImplementation(() => {});
    renderHook(() => useRunEvents(["r1"]));

    act(() => FakeEventSource.instances[0]!.emit("error", { kind: "error", msg: "boom" }));

    // Expected: the SSE failure message reaches the global toast.
    expect(err).toHaveBeenCalledWith("boom");
  });

  it("raises no toast with toastErrors:false and calls onRunEnd once per closing run", () => {
    const err = vi.spyOn(notify, "error").mockImplementation(() => {});
    const onRunEnd = vi.fn();
    renderHook(() => useRunEvents(["r1", "r2"], { toastErrors: false, onRunEnd }));
    const [a, b] = FakeEventSource.instances;

    act(() => a!.emit("error", { kind: "error", msg: "boom" }));
    // Expected: no toast, and no run has ended yet.
    expect(err).not.toHaveBeenCalled();
    expect(onRunEnd).not.toHaveBeenCalled();

    act(() => a!.onerror?.());
    // Expected: only the closed run is reported.
    expect(onRunEnd.mock.calls).toEqual([["r1"]]);

    act(() => b!.onerror?.());
    // Expected: each run is reported exactly once, in the order its stream closed.
    expect(onRunEnd.mock.calls).toEqual([["r1"], ["r2"]]);
  });
});

describe("useMultiRun", () => {
  it("loads GET /multi-agent-runs/:id", async () => {
    const run = {
      id: "m1",
      pr_id: "pr1",
      pr_number: 7,
      ran_at: "2026-12-19T10:00:00.000Z",
      agent_count: 0,
      total_duration_ms: null,
      total_cost_usd: null,
      columns: [],
      groups: [],
    };
    const fetchMock = vi.fn(async (..._args: unknown[]) => new Response(JSON.stringify(run), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useMultiRun("m1"), { wrapper: wrapperFor(qc) });

    await waitFor(() => expect(result.current.data?.pr_number).toBe(7));

    // Expected: the request goes to the multi-run endpoint for this id.
    expect(String(fetchMock.mock.calls[0]![0])).toMatch(/\/multi-agent-runs\/m1$/);
  });

  it("polls every 4 s while a column is running and stops once all are done", async () => {
    const col = (status: string) => ({ run_id: "r1", status });
    const base = { id: "m1", pr_id: "pr1", pr_number: 7, agent_count: 1, groups: [] };
    let status = "running";
    const fetchMock = vi.fn(
      async (..._args: unknown[]) =>
        new Response(JSON.stringify({ ...base, columns: [col(status)] }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const { result } = renderHook(() => useMultiRun("m1"), { wrapper: wrapperFor(qc) });
      await waitFor(() => expect(result.current.data).toBeDefined());
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // Expected: still running → a refetch after 4000 ms.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(4000);
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);

      status = "done";
      await act(async () => {
        await vi.advanceTimersByTimeAsync(4000);
      });
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(result.current.data?.columns[0]?.status).toBe("done");

      // Expected: every column done → no further polling.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(12000);
      });
      expect(fetchMock).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });
});
