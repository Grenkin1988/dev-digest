# blast

Blast radius of a pull request: the symbols it changes, who calls each one, and the HTTP endpoints and cron jobs those callers register. Everything is read from the prebuilt repo-intel index. No LLM call, no re-parsing.

## Route

`GET /pulls/:id/blast` (200 even when degraded; 404 unknown PR; 422 non-uuid `:id`).

Response = the `BlastRadius` contract (`changed_symbols`, `downstream`, `summary`) plus `degraded`, `reason`, `indexed_sha`, `stats` and `other_endpoints` (`schemas.ts`). Any response still parses as `BlastRadius`.

## Data sources

- Changed files: `pr_files` via `pullsService.detail(...).files` (the list the Files changed tab shows). It can be shorter than the git diff.
- Callers/endpoints/crons: one `repoIntel.getBlastRadius` call per request. `factsByFile` attributes endpoints and crons to the symbol whose callers live in that file.
- `indexed_sha` = `repo_index_state.last_indexed_sha`. The caller `file:line` values refer to that commit, so UI links use it (fallback: the PR head SHA).
- `viaSymbol` is name-only: two changed files declaring the same name merge into one group. Self-references are dropped by name + declaring file.
- Endpoint detection only sees single-line `app.get('/path'` registrations (`adapters/codeindex/extract.ts`).

## Degraded mapping (first match wins)

| Condition | `degraded` | `reason` |
|---|---|---|
| `REPO_INTEL_ENABLED` off | true | `flag_off` |
| index status `failed` | true | `index_failed` |
| index state has `degradedReason` | true | that reason |
| facade answered from the ripgrep fallback | true | facade reason, else `no_data` |
| index status `partial` | true (data still shown) | `index_partial` |
| otherwise | false | null |

## Log line

One `info` per request: `{ prId, repoId, files, source, indexState, indexedSha, symbols, callers, endpoints, crons, ms }` with the message `blast: read prebuilt index`, or `blast: degraded (<reason>)`. `source` is `persistent-index` exactly when the facade did not degrade.
