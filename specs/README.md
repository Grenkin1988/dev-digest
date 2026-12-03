# Cross-package specs

Index of feature specs whose behaviour changes span two or more packages (`client`,
`server`, `reviewer-core`, `mcp-server`). A spec that changes one package lives in that
package's `specs/` folder instead. Add a row whenever you add a spec here.

Specs are written by the `spec-creator` agent as `SPEC-NN-<slug>.md`. `NN` is shared across
this folder and `client/`, `server/` and `reviewer-core/specs/`. Status: `draft` →
`approved` (user) → `implemented` (doc-writer, or the main session in single-agent mode).
Each package a spec here touches also gets a pointer row in its own `specs/README.md`.

| Spec | Status | Packages | Read when |
|------|--------|----------|-----------|
