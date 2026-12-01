import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, within, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import blast from "../../../../../../../../../../messages/en/blast.json";
import { githubBlobUrl } from "@/lib/github-urls";
import type { BlastView } from "@/lib/hooks/blast";
import { BlastRadiusCard } from "./BlastRadiusCard";

const HEAD = "headsha000";
const INDEXED = "indexed111";
const REPO = "acme/payments";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const view = (over: Partial<BlastView> = {}): BlastView => ({
  changed_symbols: [
    { name: "getContext", file: "src/ctx.ts", kind: "function" },
    { name: "rateLimit", file: "src/rl.ts", kind: "function" },
  ],
  downstream: [
    {
      symbol: "getContext",
      callers: [
        { name: "agentsRoutes", file: "src/agents/routes.ts", line: 73 },
        { name: "runsRoutes", file: "src/reviews/routes.ts", line: 97 },
      ],
      endpoints_affected: ["GET /agents", "GET /pulls/:id/runs"],
      crons_affected: ["job:repo-intel-index"],
    },
    {
      symbol: "rateLimit",
      callers: [{ name: "limiter", file: "src/limiter.ts", line: 4 }],
      endpoints_affected: [],
      crons_affected: [],
    },
  ],
  summary: "2 changed symbols reach 3 callers, 2 endpoints and 1 cron.",
  degraded: false,
  reason: null,
  indexed_sha: INDEXED,
  stats: { symbols: 2, callers: 3, endpoints: 2, crons: 1 },
  other_endpoints: [],
  ...over,
});

const json = (status: number, body: unknown) => ({
  ok: status < 400,
  status,
  statusText: status < 400 ? "OK" : "Error",
  json: async () => body,
});

/** fetch stub routed by "METHOD /path". Returns the recorded calls. */
function stubFetch(routes: Record<string, () => unknown>) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const key = `${init?.method ?? "GET"} ${new URL(url).pathname}`;
      calls.push(key);
      const h = routes[key];
      if (!h) throw new Error(`unexpected request ${key}`);
      return h();
    }),
  );
  return calls;
}

function renderCard(repoFullName: string | null = REPO) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <NextIntlClientProvider locale="en" messages={{ blast }}>
        <BlastRadiusCard prId="pr-1" headSha={HEAD} repoId="repo-1" repoFullName={repoFullName} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

const BLAST = "GET /pulls/pr-1/blast";

describe("BlastRadiusCard", () => {
  it("renders stats, caller links pinned to the indexed SHA, and separate endpoint/cron badges", async () => {
    stubFetch({ [BLAST]: () => json(200, view()) });
    renderCard();

    expect(await ready()).toBeTruthy();
    const stats = within(screen.getByTestId("blast-stats"));
    expect(stats.getByText("3").parentElement?.textContent).toContain("callers");
    expect(stats.getByText("1").parentElement?.textContent).toContain("cron/jobs");

    // first group open by default, second collapsed
    const callers = screen.getAllByTestId("blast-caller");
    expect(callers).toHaveLength(2);
    const link = screen.getByRole("link", { name: /src\/agents\/routes\.ts:73/ });
    expect(link.getAttribute("href")).toBe(githubBlobUrl(REPO, INDEXED, "src/agents/routes.ts", 73));
    expect(link.getAttribute("href")).not.toContain(HEAD);

    expect(screen.getAllByTestId("blast-endpoint").map((e) => e.textContent)).toEqual([
      "GET /agents",
      "GET /pulls/:id/runs",
    ]);
    expect(screen.getAllByTestId("blast-cron").map((e) => e.textContent)).toEqual(["job:repo-intel-index"]);
    expect(screen.queryByTestId("blast-degraded")).toBeNull();
  });

  it("falls back to the PR head SHA when the index has none", async () => {
    stubFetch({ [BLAST]: () => json(200, view({ indexed_sha: null })) });
    renderCard();
    const link = await screen.findByRole("link", { name: /src\/agents\/routes\.ts:73/ });
    expect(link.getAttribute("href")).toBe(githubBlobUrl(REPO, HEAD, "src/agents/routes.ts", 73));
  });

  it("collapses and expands a group with its toggle", async () => {
    stubFetch({ [BLAST]: () => json(200, view()) });
    renderCard();
    await ready();

    fireEvent.click(screen.getByRole("button", { name: "Collapse callers of getContext" }));
    expect(screen.queryAllByTestId("blast-caller")).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Expand callers of rateLimit" }));
    expect(screen.getAllByTestId("blast-caller")).toHaveLength(1);
    const toggle = screen.getByRole("button", { name: "Collapse callers of rateLimit" });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
  });

  it("shows the empty state when no symbol has callers", async () => {
    stubFetch({
      [BLAST]: () =>
        json(
          200,
          view({
            changed_symbols: [{ name: "x", file: "a.ts", kind: "function" }],
            downstream: [],
            stats: { symbols: 1, callers: 0, endpoints: 0, crons: 0 },
          }),
        ),
    });
    renderCard();
    const empty = await screen.findByTestId("blast-empty");
    expect(empty.textContent).toBe("1 changed symbol(s), no downstream callers found.");
    expect(screen.queryByTestId("blast-symbol")).toBeNull();
  });

  it("shows other endpoints that no group owns", async () => {
    stubFetch({ [BLAST]: () => json(200, view({ other_endpoints: ["GET /health"] })) });
    renderCard();
    await ready();
    expect(screen.getByText("Other affected endpoints:")).toBeTruthy();
    expect(screen.getAllByTestId("blast-endpoint").map((e) => e.textContent)).toContain("GET /health");
  });

  it("shows the degraded marker with the reason, keeps the data, and Resync POSTs to /repos/:id/resync", async () => {
    const calls = stubFetch({
      [BLAST]: () => json(200, view({ degraded: true, reason: "index_partial" })),
      "POST /repos/repo-1/resync": () => json(202, { status: "queued" }),
    });
    renderCard();

    const marker = await screen.findByTestId("blast-degraded");
    expect(marker.getAttribute("data-reason")).toBe("index_partial");
    expect(marker.textContent).toContain("Index is partial; some callers may be missing.");
    expect(screen.getByText("Limited data")).toBeTruthy();
    expect(screen.getAllByTestId("blast-caller").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: /Resync/ }));
    await waitFor(() => expect(calls).toContain("POST /repos/repo-1/resync"));
    // success invalidates the blast prefix, so the card refetches
    await waitFor(() => expect(calls.filter((c) => c === BLAST).length).toBeGreaterThan(1));
  });

  it("flag_off shows the reason and no Resync button", async () => {
    stubFetch({ [BLAST]: () => json(200, view({ degraded: true, reason: "flag_off" })) });
    renderCard();
    const marker = await screen.findByTestId("blast-degraded");
    expect(marker.getAttribute("data-reason")).toBe("flag_off");
    expect(screen.queryByRole("button", { name: /Resync/ })).toBeNull();
  });

  it("renders callers as plain text, without links, when the repo name is unknown", async () => {
    stubFetch({ [BLAST]: () => json(200, view()) });
    renderCard(null);
    await ready();
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    expect(screen.getByText("src/agents/routes.ts:73")).toBeTruthy();
  });

  it("shows an inline error with Retry when the request fails", async () => {
    stubFetch({ [BLAST]: () => json(500, { error: { code: "internal", message: "boom" } }) });
    renderCard();
    await waitFor(() => expect(screen.getByTestId("blast-card").getAttribute("data-state")).toBe("error"));
    expect(screen.getByText("Could not load the blast radius.")).toBeTruthy();
  });
});

/** The card renders immediately in a loading state; wait for data. */
async function ready() {
  return waitFor(() => {
    const card = screen.getByTestId("blast-card");
    expect(card.getAttribute("data-state")).not.toBe("loading");
    return card;
  });
}
