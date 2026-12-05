# PR Brief and diff deep links (client)

Type: reference. Spec: [SPEC-02](../../specs/SPEC-02-pr-brief.md). API and generation: [`server/docs/pr-brief.md`](../../server/docs/pr-brief.md).

Paths below are under `client/src/`. `PR_DIR` = `app/repos/[repoId]/pulls/[number]/_components`.

## Data hooks

| Hook | Call | Evidence |
|------|------|----------|
| `usePrBrief(prId)` | `GET /pulls/:id/brief` | `lib/hooks/brief.ts:11-17` |
| `useGenerateBrief(prId)` | `POST /pulls/:id/brief`; the response replaces the cached query data; `meta.silentError` | `lib/hooks/brief.ts:21-31` |

The global mutation error toast skips mutations with `meta.silentError === true`, because the card shows the failure inline (`lib/providers.tsx:42-44`). Query keys: `briefKeys.forPr` (`lib/hooks/keys.ts`).

## PrBriefCard (Overview tab)

`OverviewTab` wraps the Intent and Blast radius cards in `PrBriefCard` and passes the PR number (`PR_DIR/OverviewTab/OverviewTab.tsx:70-80`). The component is `PR_DIR/OverviewTab/_components/PrBriefCard/PrBriefCard.tsx`.

| State | What shows | Evidence |
|-------|------------|----------|
| No brief | Empty text and a Generate button | `PrBriefCard.tsx:79-83` |
| Loading or generating | Skeleton; the button is disabled; the section has `aria-busy` | `:51`, `:60`, `:63-70` |
| Brief | "AI-generated" badge, summary, missing-data note, Risk areas, Review focus with a count, footer (relative time, short SHA, model, cost) | `:116-150` |
| Stale | Badge with both short SHAs and a Refresh button. Stale is `data.stale` or `brief.head_sha !== headSha` | `:39`, `:120` (`StaleBadge`) |
| Query failed, no brief | Error with Retry; the rest of the tab still renders | `:61-62` |
| Generate or Refresh failed | Inline error with Retry; the shown brief stays. A `config_error` shows the server message and a Settings link | `:40-43`, `:85-93`, `_components/BriefError/BriefError.tsx:31-47` |

Helpers (`PrBriefCard/helpers.ts`): `sortRisks` orders high, medium, low and keeps model order within a severity (`:11`); `formatRef` gives `path`, `path:a` or `path:a-b` (`:19`); `diffHref` builds `<base>?tab=diff&file=<encoded>[&line=n]`, adding `line` only for a positive integer (`:26-29`); `missingItems` lists missing, truncated and dropped inputs (`:43`).

- Risks: `RiskItem` shows a severity icon with text, the title and the first ref as a link. A button with `aria-expanded` reveals the explanation and all refs (`_components/RiskItem/RiskItem.tsx:26-48`). An empty list shows `noRisks` (`_components/RiskList/RiskList.tsx:22`).
- Focus: each item is a `next/link` to `diffHref(base, file, line)` (`_components/FocusList/FocusList.tsx:29`). An empty list shows `noFocus` (`messages/en/brief.json:21`).
- Model text is rendered as React text nodes, not HTML or markdown.
- Strings come from the `brief` namespace (`messages/en/brief.json`); `block.risks` reads "Risk areas" (`:6`).

## Files changed deep link

```mermaid
flowchart LR
  URL["?tab=diff&file=&line="] --> P["usePrDetailParams<br/>diffTarget"]
  P --> V["PrDetailView"]
  V --> T["DiffTab<br/>target"]
  T -->|file not in diff| N["FileNotInDiffNotice"]
  T --> D["DiffViewer / FileGroup"]
  D --> F["FileCard<br/>isTarget, targetLine"]
  F --> L["CodeLine<br/>highlighted"]
```

Grounded in `PR_DIR/PrDetailView/usePrDetailParams.ts:18`, `DiffTab/DiffTab.tsx:34-59`, `:118-124`, `components/diff-viewer/FileGroup/FileGroup.tsx:71`, `FileCard/FileCard.tsx:51-95`.

- `parseDiffTarget(search)` reads `file` and `line`; `setTab` clears both (`PR_DIR/PrDetailView/helpers.ts:29`, `usePrDetailParams.ts:19`). The diff order choice is not touched.
- `FileGroup` opens when it holds the target file (`components/diff-viewer/FileGroup/FileGroup.tsx:32`).
- `FileCard` opens, scrolls to the line (or the card), and highlights for `TARGET_HIGHLIGHT_MS` = 2,000 ms (`FileCard.tsx:80`, `:92-94`; `diff-viewer/constants.ts:18`). `CodeLine` carries `data-new-line` and a highlight style (`CodeLine/CodeLine.tsx:63`, `:67`).
- A line outside the rendered hunks shows "Line N is outside the shown diff." (`FileCard.tsx:38`, `:70`, `:160`; `diff-viewer/helpers.ts:18`, `lineInRendered`).
- A file not in the PR's diff shows "File not in this PR's diff" in a `role="status"` notice and the tab stays usable (`DiffTab.tsx:34-40`, `:59`, `:118`).

## Open questions

- None known.
