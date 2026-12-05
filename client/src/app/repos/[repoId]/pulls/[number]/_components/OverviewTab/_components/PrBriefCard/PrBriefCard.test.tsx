import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, within, waitFor, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PrBriefRecord, PrBriefResponse } from "@devdigest/shared";
import brief from "../../../../../../../../../../messages/en/brief.json";
import { Providers } from "@/lib/providers";
import { notify } from "@/lib/toast";
import { stubApi, callsOf, type ApiReply } from "@/test/project-context";
import { PrBriefCard } from "./PrBriefCard";

/** @testing-library/user-event is not a dependency: a click is a fireEvent. */
const userEvent = {
  setup: () => ({ click: async (el: Element) => void fireEvent.click(el) }),
};

const NOW = new Date("2026-12-06T00:00:00.000Z");
const HEAD = "abc1234def";
const GET = "GET /pulls/pr-1/brief";
const POST = "POST /pulls/pr-1/brief";

const record = (over: Partial<PrBriefRecord> = {}): PrBriefRecord => ({
  summary: "Adds a token-bucket rate limiter.",
  risks: [
    {
      kind: "behaviour",
      title: "Low risk title",
      explanation: "Low explanation.",
      severity: "low",
      refs: [{ file: "src/low.ts", line_start: 3, line_end: 4 }],
    },
    {
      kind: "security",
      title: "High risk title",
      explanation: "High explanation.",
      severity: "high",
      refs: [
        { file: "src/my file#1.ts", line_start: 10, line_end: 20 },
        { file: "src/second.ts" },
      ],
    },
  ],
  review_focus: [
    { file: "src/config.ts", line: 2, reason: "default limit" },
    { file: "src/a b.ts", line: 9, reason: "wiring" },
  ],
  head_sha: HEAD,
  generated_at: "2026-12-05T00:00:00.000Z",
  provider: "openrouter",
  model: "acme/model-x",
  tokens_in: 1,
  tokens_out: 1,
  cost_usd: 0.0123,
  inputs: [],
  missing: [],
  dropped: { risks: 0, review_focus: 0 },
  ...over,
});

const response = (b: PrBriefRecord | null, stale = false, head = HEAD): PrBriefResponse => ({
  brief: b,
  current_head_sha: head,
  stale,
});
const ok = (body: unknown): ApiReply => ({ body });

function renderCard(routes: Record<string, ApiReply | (() => ApiReply | Promise<ApiReply>)>, headSha = HEAD) {
  const fetchMock = stubApi(routes);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="en" messages={{ brief }} now={NOW} timeZone="UTC">
        <PrBriefCard prId="pr-1" headSha={headSha} repoId="repo-1" number={482}>
          <div data-testid="below">intent and blast</div>
        </PrBriefCard>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return fetchMock;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("PrBriefCard: empty and generate (AC-28, AC-29)", () => {
  it("shows the empty state, then a busy skeleton with a disabled button, then the brief; the children stay below", async () => {
    const user = userEvent.setup();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const fetchMock = renderCard({
      [GET]: ok(response(null)),
      [POST]: async () => {
        await gate;
        return ok(response(record()));
      },
    });

    expect(await screen.findByText("No brief yet for this PR.")).toBeInTheDocument();
    expect(screen.getByTestId("below")).toBeInTheDocument();
    expect(screen.queryByTestId("brief-skeleton")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Generate brief" }));
    const card = screen.getByTestId("pr-brief-card");
    await waitFor(() => expect(card).toHaveAttribute("aria-busy", "true"));
    expect(screen.getByTestId("brief-skeleton")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Generating/ })).toBeDisabled();

    release();
    expect(await screen.findByText("Adds a token-bucket rate limiter.")).toBeInTheDocument();
    expect(card).toHaveAttribute("aria-busy", "false");
    expect(screen.queryByTestId("brief-skeleton")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeEnabled();
    expect(callsOf(fetchMock).filter((c) => c === POST)).toHaveLength(1);
  });

  it("loading a stored brief makes only the GET call, never a POST (no model call on open)", async () => {
    const fetchMock = renderCard({ [GET]: ok(response(record())) });
    expect(await screen.findByText("Adds a token-bucket rate limiter.")).toBeInTheDocument();
    expect(callsOf(fetchMock)).toEqual([GET]);
  });
});

describe("PrBriefCard: brief content (AC-30 to AC-35, AC-43)", () => {
  it("shows the 'Risk areas' heading, risks high first, and the review focus in order", async () => {
    renderCard({ [GET]: ok(response(record())) });
    await screen.findByText("Adds a token-bucket rate limiter.");

    expect(screen.getByRole("heading", { name: /Risk areas/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Review focus \(2\)/ })).toBeInTheDocument();
    const titles = screen.getAllByText(/risk title/).map((n) => n.textContent);
    expect(titles).toEqual(["High risk title", "Low risk title"]);

    const focus = screen.getAllByRole("link").filter((a) => /^src\/(config|a b)\.ts:/.test(a.textContent ?? ""));
    expect(focus.map((a) => a.textContent)).toEqual(["src/config.ts:2", "src/a b.ts:9"]);
  });

  it("links a focus item and a risk's first ref into Files changed with an encoded file and the line (AC-34, AC-35)", async () => {
    renderCard({ [GET]: ok(response(record())) });
    await screen.findByText("Adds a token-bucket rate limiter.");
    expect(screen.getByRole("link", { name: "src/config.ts:2" })).toHaveAttribute(
      "href",
      "/repos/repo-1/pulls/482?tab=diff&file=src%2Fconfig.ts&line=2",
    );
    expect(screen.getByRole("link", { name: "src/a b.ts:9" })).toHaveAttribute(
      "href",
      "/repos/repo-1/pulls/482?tab=diff&file=src%2Fa%20b.ts&line=9",
    );
    expect(screen.getByRole("link", { name: "src/my file#1.ts:10-20" })).toHaveAttribute(
      "href",
      "/repos/repo-1/pulls/482?tab=diff&file=src%2Fmy%20file%231.ts&line=10",
    );
  });

  it("a risk shows one ref collapsed; expanding shows the explanation and every ref (AC-32)", async () => {
    const user = userEvent.setup();
    renderCard({ [GET]: ok(response(record())) });
    await screen.findByText("Adds a token-bucket rate limiter.");

    const item = screen.getByText("High risk title").closest("li")!;
    expect(within(item).queryByText("High explanation.")).not.toBeInTheDocument();
    expect(within(item).getAllByRole("link")).toHaveLength(1);
    expect(within(item).getByText("high")).toBeInTheDocument();

    const toggle = within(item).getByRole("button", { name: "Show details" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle);
    expect(within(item).getByText("High explanation.")).toBeInTheDocument();
    expect(within(item).getAllByRole("link")).toHaveLength(2);
    expect(within(item).getByRole("link", { name: "src/second.ts" })).toBeInTheDocument();
    expect(within(item).getByRole("button", { name: "Hide details" })).toHaveAttribute("aria-expanded", "true");
  });

  it("shows friendly lines for no risks and no focus, and the footer with model and cost (AC-33)", async () => {
    renderCard({ [GET]: ok(response(record({ risks: [], review_focus: [] }))) });
    await screen.findByText("Adds a token-bucket rate limiter.");
    expect(screen.getByText("No notable risks flagged.")).toBeInTheDocument();
    expect(screen.getByText("No review focus items.")).toBeInTheDocument();
    expect(screen.getByText(/abc1234 · acme\/model-x · \$0\.012/)).toBeInTheDocument();
  });

  it("renders model text as plain text: <b> and [x](y) stay literal (AC-42)", async () => {
    const user = userEvent.setup();
    const nasty = "<b>bold</b> [x](http://evil.test)";
    const { container } = (() => {
      renderCard({
        [GET]: ok(
          response(
            record({
              summary: nasty,
              risks: [{ kind: "k", title: nasty, explanation: nasty, severity: "high", refs: [{ file: "a.ts" }] }],
              review_focus: [{ file: "a.ts", line: 1, reason: nasty }],
            }),
          ),
        ),
      });
      return { container: document.body };
    })();
    await screen.findAllByText(nasty, { exact: false });
    await user.click(screen.getByRole("button", { name: "Show details" }));
    expect(container.querySelector("b")).toBeNull();
    expect(container.querySelector('a[href*="evil"]')).toBeNull();
    expect(screen.getAllByText(nasty, { exact: false }).length).toBeGreaterThanOrEqual(4);
  });
});

describe("PrBriefCard: stale and missing data (AC-36, AC-37, AC-38)", () => {
  it("a brief for an older head shows the stale badge with both short SHAs and a Refresh button that regenerates", async () => {
    const user = userEvent.setup();
    const fresh = record({ head_sha: "newsha1234" });
    const fetchMock = renderCard(
      {
        [GET]: ok(response(record({ head_sha: "oldsha9999" }), true, "newsha1234")),
        [POST]: ok(response(fresh, false, "newsha1234")),
      },
      "newsha1234",
    );
    expect(await screen.findByText("Stale: brief at oldsha9, PR head is newsha1")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(screen.queryByText(/Stale:/)).not.toBeInTheDocument());
    expect(callsOf(fetchMock).filter((c) => c === POST)).toHaveLength(1);
  });

  it("a brief at the current head is not stale", async () => {
    renderCard({ [GET]: ok(response(record())) });
    await screen.findByText("Adds a token-bucket rate limiter.");
    expect(screen.queryByText(/Stale:/)).not.toBeInTheDocument();
  });

  it("lists what the brief could not use, in one Missing data note", async () => {
    renderCard({
      [GET]: ok(
        response(
          record({
            missing: [
              { input: "intent", reason: "not_derived" },
              { input: "issue", ref: "#12", reason: "no_token" },
              { input: "docs", reason: "no_clone" },
            ],
            inputs: [
              { kind: "body", ref: "pr-description", tokens: 9, truncated: true, dropped: false },
              { kind: "doc", ref: "docs/a.md", tokens: 9, truncated: true, dropped: true },
            ],
          }),
        ),
      ),
    });
    const note = await screen.findByTestId("brief-missing");
    expect(note).toHaveTextContent(
      "Missing data: intent (not derived) · issue #12 (no token) · docs (no clone) · PR body truncated · 1 docs dropped",
    );
  });

  it("shows no Missing data note when nothing is missing", async () => {
    renderCard({ [GET]: ok(response(record())) });
    await screen.findByText("Adds a token-bucket rate limiter.");
    expect(screen.queryByTestId("brief-missing")).not.toBeInTheDocument();
  });
});

describe("PrBriefCard: errors (AC-39, AC-40, AC-41)", () => {
  const errBody = (code: string, message: string): ApiReply => ({ status: code === "config_error" ? 500 : 502, body: { error: { code, message } } });

  beforeEach(() => {
    vi.spyOn(notify, "error").mockImplementation(() => {});
  });

  // The real provider stack, so the global mutation error handler is the one under test.
  function renderWithProviders(routes: Record<string, ApiReply | (() => ApiReply | Promise<ApiReply>)>) {
    const fetchMock = stubApi(routes);
    render(
      <NextIntlClientProvider locale="en" messages={{ brief }} now={NOW} timeZone="UTC">
        <Providers>
          <PrBriefCard prId="pr-1" headSha={HEAD} repoId="repo-1" number={482} />
        </Providers>
      </NextIntlClientProvider>,
    );
    return fetchMock;
  }

  it("a failed generate shows an inline alert with Retry, raises no toast, and Retry calls POST again", async () => {
    const user = userEvent.setup();
    let n = 0;
    const fetchMock = renderWithProviders({
      [GET]: ok(response(null)),
      [POST]: () => (++n === 1 ? errBody("external_service_error", "Brief model call failed") : ok(response(record()))),
    });
    await user.click(await screen.findByRole("button", { name: "Generate brief" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Couldn't generate the brief.");
    expect(within(alert).queryByRole("link", { name: "Open Settings" })).not.toBeInTheDocument();
    expect(notify.error).not.toHaveBeenCalled();

    await user.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Adds a token-bucket rate limiter.")).toBeInTheDocument();
    expect(callsOf(fetchMock).filter((c) => c === POST)).toHaveLength(2);
    expect(notify.error).not.toHaveBeenCalled();
  });

  it("a config_error shows the server message and a link to Settings", async () => {
    const user = userEvent.setup();
    renderWithProviders({
      [GET]: ok(response(null)),
      [POST]: errBody("config_error", "No API key for openrouter. Add one in Settings."),
    });
    await user.click(await screen.findByRole("button", { name: "Generate brief" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("No API key for openrouter. Add one in Settings.");
    expect(within(alert).getByRole("link", { name: "Open Settings" })).toHaveAttribute("href", "/settings");
    expect(notify.error).not.toHaveBeenCalled();
  });

  it("a failed refresh keeps the earlier brief on screen next to the error", async () => {
    const user = userEvent.setup();
    renderWithProviders({
      [GET]: ok(response(record())),
      [POST]: errBody("external_service_error", "Brief model call failed"),
    });
    await user.click(await screen.findByRole("button", { name: "Refresh" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't generate the brief.");
    await waitFor(() => expect(screen.getByRole("button", { name: "Refresh" })).toBeEnabled());
    expect(screen.getByText("Adds a token-bucket rate limiter.")).toBeInTheDocument();
  });

  it("a failed load shows an inline error with Retry that refetches", async () => {
    const user = userEvent.setup();
    let n = 0;
    const fetchMock = renderCard({
      [GET]: () => (++n === 1 ? { status: 500, body: { error: { code: "internal", message: "boom" } } } : ok(response(record()))),
    });
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Couldn't load the brief.");
    await user.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Adds a token-bucket rate limiter.")).toBeInTheDocument();
    expect(callsOf(fetchMock).filter((c) => c === GET).length).toBeGreaterThanOrEqual(2);
  });
});
