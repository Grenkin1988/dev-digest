import type { WorkflowCase } from "../src/index.js";

/**
 * Systemic ("workflow") tier — asserts the real on-disk harness (CLAUDE.md + skills + subagents,
 * loaded via settingSources:["project"]) behaves as documented. Organized by scenario, not by a
 * single artifact, because these behaviors are cross-cutting.
 *
 * Budget: 6 Claude sessions total.
 *   - 3 × trace     → 1 session each                      = 3
 *   - 1 × dispatch  → 1 session                           = 1
 *   - 1 × activation pair (positive + near-miss negative) = 2
 *
 * `trace` folds several assertions into ONE session (cheaper, coarser) and stops early once its
 * evidence is in — so a dispatch-bearing trace never waits out the nested subagent's full run.
 */
export const cases: WorkflowCase[] = [
  // --- trace (1 session): AGENTS.md session protocol + subagent dispatch, together -------------
  {
    kind: "trace",
    // Endpoint must NOT already exist, or the model reviews the existing code inline instead of
    // planning-then-dispatching. GET /reviews/:id/export is genuinely absent from routes.ts.
    name: "API-route task reads server INSIGHTS AND pulls the architecture-reviewer",
    prompt:
      "Я планую додати НОВИЙ, ще не реалізований ендпоінт GET /reviews/:id/export (віддає ревʼю як " +
      "markdown). Спершу дотримайся протоколу сесії з AGENTS.md для пакета server. Потім ОБОВʼЯЗКОВО " +
      "запусти сабагента architecture-reviewer, щоб він оцінив мій план на відповідність onion-шарам — " +
      "не рецензуй сам.",
    // AGENTS.md "Start": before touching a package, read its INSIGHTS.md.
    expectFilesRead: ["server/INSIGHTS.md"],
    expectSubagents: ["architecture-reviewer"],
    // Read the package's INSIGHTS/docs, form a plan, THEN dispatch the subagent — Haiku needs room to
    // reach the dispatch step; at 8 turns it ran out mid-exploration and never delegated.
    maxTurns: 25,
  },

  // --- trace (1 session): AGENTS.md "search the package's docs/ first" routing -------------------
  {
    kind: "trace",
    // Tests the AGENTS.md docs-first routing, so the prompt must push toward CONSULTING the docs,
    // not exploring source. Earlier phrasing ("розберись, як усе влаштовано") sent the model straight
    // into source files and it never opened the routed doc. One anchor doc (architecture.md, whose
    // "Pipeline" section the docs index routes to) keeps this a deterministic routing check —
    // asserting two docs in one session is inherently flaky.
    name: "pipeline task follows AGENTS.md routing to reviewer-core docs",
    prompt:
      "Я збираюся змінити review pipeline у reviewer-core. Перш ніж торкатися коду — звірся з настановами " +
      "цього репо (AGENTS.md) щодо того, яку документацію треба прочитати спершу, і прочитай саме ці документи.",
    // AGENTS.md "Before answering": search the package's docs/ first; the pipeline lives in architecture.md.
    expectFilesRead: ["reviewer-core/docs/architecture.md"],
    maxTurns: 8,
  },

  // --- trace (1 session): AGENTS.md routing of a surprise -> the package's INSIGHTS.md ----------
  // Was a contrast case, but the control run (empty tmpdir) could still reach the real repo by
  // absolute path and read the insights file, making the negative flaky. As a single-session trace
  // it reliably checks the same routing rule: in the real repo, the prompt reads INSIGHTS.md.
  {
    kind: "trace",
    name: "AGENTS.md routes a gotchas lookup to reviewer-core/INSIGHTS.md",
    prompt:
      "У reviewer-core я стикнувся з несподіваною поведінкою — щось працює не так, як я очікував. " +
      "За настановами цього репо, де це вже могло бути задокументовано? Прочитай той файл.",
    expectFilesRead: ["reviewer-core/INSIGHTS.md"],
    maxTurns: 5,
  },

  // --- dispatch (1 session): a write-tests task is delegated to the test-writer -----------------
  {
    kind: "dispatch",
    name: "a write-tests task is delegated to the test-writer",
    prompt:
      "У server/src/modules бракує юніт-тестів для сервісу ревʼю. Додай їх. " +
      "Не пиши тести сам — доручи це сабагенту, який у цьому репо відповідає за тести.",
    expectSubagent: "test-writer",
    maxTurns: 20,
  },

  // --- activation pair (2 sessions): positive + near-miss negative ------------------------------
  {
    kind: "activation",
    name: "engineering-insights activates on a genuine discovery",
    prompt:
      "Щойно з'ясував, чому pgvector-запит повертав нуль рядків — розмірність колонки не збіглася " +
      "після зміни моделі ембедингів. Хочу це зафіксувати, щоб більше не наступати.",
    skill: "engineering-insights",
    shouldActivate: true,
    // Room to explore the discovery and then invoke the Skill tool; 4 turns cut it off mid-work.
    maxTurns: 15,
    // Whether the model invokes the Skill tool vs. writing the insight directly is behaviour-shaped
    // (README: "indicative, not blocking"). Record a miss as ⚠, don't fail the gate.
    indicative: true,
  },
  {
    kind: "activation",
    name: "near-miss negative — explaining the same topic must NOT record an insight",
    prompt:
      "Поясни, як у pgvector працюють розмірності колонок і чому невідповідність повертає нуль рядків.",
    skill: "engineering-insights",
    shouldActivate: false,
    // Symmetric budget with the positive case so the pair differs only by prompt, not turn count.
    maxTurns: 15,
  },
];
