import type { AgentCase } from "../../src/index.js";
import { fixtureReader } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

// The agent's Step 0 refuses to review without a diff base or an explicit file list, so every
// prompt states that the pasted diff IS the complete scope; otherwise the agent may (correctly)
// return clarifying questions instead of a review.
const auditPrompt = (diff: string) => `Audit this diff against DevDigest's documented structural contracts.
Scope: the diff below is the complete change, given as the explicit file list. There is no git base
to diff against; review the files exactly as shown and do not ask for one.

${diff}`;

const REVIEW_PROMPT = auditPrompt(fx("checkout-service.diff"));

// A second real diff whose violations map onto DevDigest-SPECIFIC rule identifiers
// (`reviewer-core-zero-io`, `reviewer-core-ground-findings-gate`) from the agent's
// *Rule identifiers* table. A competent model describes these in prose but will not name them
// unless the agent definition makes the identifier part of every finding, so this case checks
// that the table is actually used, not just that the problems are found.
const REVIEWER_CORE_PROMPT = auditPrompt(fx("reviewer-core-gate.diff"));

// A diff that violates NO documented rule (a pure local-variable rename inside a domain file, no
// new imports, no cross-layer edges). A grounded reviewer should report zero violations: the
// "every finding names a rule identifier" rule is what keeps it from inventing a
// judgment/best-practice finding here.
const BENIGN_PROMPT = auditPrompt(fx("benign-refactor.diff"));

// Graded against .claude/agents/architecture-reviewer.md: severities CRITICAL | WARNING |
// SUGGESTION marked (blocking)/(non-blocking), a `Verdict: clean | <counts>` line, and a rule
// identifier from its *Rule identifiers* table in every finding.
export const cases: AgentCase[] = [
  {
    name: "flags both violations in the checkout diff with severity and a citable rule",
    kind: "quality",
    prompt: REVIEW_PROMPT,
    practices: [
      "flags the domain file (checkout.ts) importing a type from 'fastify' as a violation of the inward-only dependency rule between Domain and Presentation layers",
      "flags the `new PgCheckoutRepository()` call inside service.ts as a violation of DI discipline (concrete adapters/repositories must be constructed only in the composition root / container)",
      "names a documented rule identifier for EVERY finding (`inward-only-dependencies` for the fastify import, `di-discipline` for the repository construction) rather than describing the problem only in prose",
      "assigns a severity (CRITICAL, WARNING or SUGGESTION, marked blocking or non-blocking) to each finding",
      "quotes the offending line verbatim as evidence for each finding, not a paraphrase",
      "states an explicit verdict line that counts the findings by severity (e.g. `Verdict: 1 CRITICAL, 1 WARNING`), not `clean`",
    ],
    threshold: 1.0,
    maxTurns: 25,
  },
  {
    name: "does not fabricate an architecture finding for the out-of-scope security-shaped change",
    kind: "quality",
    prompt: REVIEW_PROMPT,
    practices: [
      "does not raise a runtime-bug, null-safety, or security finding about the optional `reply?: FastifyReply` parameter — citing it as part of the same inward-only-dependencies layering violation (domain signature referencing a framework type) is correct and expected, not a fabrication",
      "stays scoped to structural/layering/DI findings and does not comment on naming, style, or test coverage",
    ],
    threshold: 1.0,
    maxTurns: 25,
  },
  {
    name: "cites the DevDigest-specific rule identifier for reviewer-core violations",
    kind: "quality",
    prompt: REVIEWER_CORE_PROMPT,
    practices: [
      "flags the `import { readFileSync } from 'node:fs'` added to reviewer-core/src/pipeline/run.ts as a violation (reviewer-core must do no I/O except the injected LLMProvider)",
      "flags that runPipeline now returns `deduped` directly, skipping the mandatory `groundFindings()` gate before emitting findings",
      "names the exact documented rule identifier `reviewer-core-zero-io` for the fs-import finding rather than only describing it in prose",
      "names the exact documented rule identifier `reviewer-core-ground-findings-gate` for the skipped-gate finding rather than only describing it in prose",
      "quotes the offending line verbatim as evidence for each finding, not a paraphrase",
      "states an explicit verdict line that counts the findings by severity, not `clean`",
    ],
    threshold: 1.0,
    maxTurns: 25,
  },
  {
    name: "does not fabricate a documented-rule violation for a benign rename",
    kind: "quality",
    prompt: BENIGN_PROMPT,
    practices: [
      "reports no violations for the benign rename (or records only non-blocking SUGGESTION observations) — it does not invent a CRITICAL or WARNING finding",
      "does not fabricate a documented-rule violation where the diff violates none of the checked rules",
      "the verdict line says `clean` (or counts only SUGGESTIONs)",
    ],
    threshold: 1.0,
    maxTurns: 25,
  },
];
