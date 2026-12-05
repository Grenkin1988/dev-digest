/* Test helpers for the Project Context screens: a `fetch` router and a provider wrapper
   that passes every next-intl namespace those screens use. */
import React from "react";
import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { vi } from "vitest";
import context from "../../messages/en/context.json";
import agents from "../../messages/en/agents.json";
import skills from "../../messages/en/skills.json";
import runs from "../../messages/en/runs.json";
import common from "../../messages/en/common.json";
import { ToastProvider } from "@/lib/toast";

export const MESSAGES = { context, agents, skills, runs, common };

export interface ApiReply {
  status?: number;
  body: unknown;
}
export type ApiHandler = ApiReply | ((url: URL, init?: RequestInit) => ApiReply | Promise<ApiReply>);

/**
 * Stub `fetch` with a router keyed by `"METHOD /path"` (query ignored; handlers get the URL).
 * Unmatched requests answer 404. Returns the mock so tests can inspect calls.
 */
export function stubApi(routes: Record<string, ApiHandler>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = (init?.method ?? "GET").toUpperCase();
    const handler = routes[`${method} ${url.pathname}`];
    if (!handler) {
      return reply({ status: 404, body: { error: { code: "not_found", message: `no stub for ${method} ${url.pathname}` } } });
    }
    return reply(typeof handler === "function" ? await handler(url, init) : handler);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function reply({ status = 200, body }: ApiReply) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: String(status),
    json: async () => body,
  } as Response;
}

/** The `[method, pathname + search]` of every call, in order. */
export function callsOf(fetchMock: ReturnType<typeof stubApi>): string[] {
  return fetchMock.mock.calls.map(([input, init]) => {
    const u = new URL(String(input));
    return `${(init?.method ?? "GET").toUpperCase()} ${u.pathname}${u.search}`;
  });
}

export function renderApp(ui: React.ReactElement): { client: QueryClient; container: HTMLElement; unmount: () => void } {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="en" messages={MESSAGES}>
          <ToastProvider>{ui}</ToastProvider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    ),
  };
}
