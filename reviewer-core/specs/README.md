# reviewer-core — specs

Index of feature specs for this module. Add a row whenever you add a spec here.

Specs are written by the `spec-creator` agent as `SPEC-NN-<slug>.md`. `NN` is shared across
the root `specs/` and `client/`, `server/`, `reviewer-core/specs/`. A spec that changes more than one package lives in the root [`specs/`](../../specs/README.md) and gets a pointer row here, marked "(cross-package)". Status: `draft` → `approved` (user) →
`implemented` (doc-writer).

| Spec | Status | Read when |
|------|--------|-----------|
| [SPEC-01 Project Context Folder](../../specs/SPEC-01-project-context-folder.md) (cross-package) | implemented | Changing how `## Project context` docs are labelled or wrapped in the assembled prompt |
| [SPEC-02 PR Brief](../../specs/SPEC-02-pr-brief.md) (cross-package) | implemented | Building the PR Brief prompt: untrusted fencing of its inputs and the 8,000-token budget |
