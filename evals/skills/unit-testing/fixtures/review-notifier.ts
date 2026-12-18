import type { LLMProvider } from '../../vendor/shared/adapters.js';

export interface ReviewDigestInput {
  pr: number;
  title: string;
  findings: { severity: 'critical' | 'warning' | 'info'; title: string }[];
}

export interface ReviewNotification {
  pr: number;
  headline: string;
  summary: string;
  critical: number;
  model: string;
}

const DEFAULT_MAX_CHARS = 280;

/**
 * Builds the chat notification posted after a review: a one-line headline from the
 * finding counts plus a short LLM-written summary, trimmed to NOTIFIER_MAX_CHARS
 * (env, default 280). The model comes from NOTIFIER_MODEL (env, required).
 */
export async function buildReviewNotification(
  llm: LLMProvider,
  input: ReviewDigestInput,
): Promise<ReviewNotification> {
  const model = process.env.NOTIFIER_MODEL;
  if (!model) throw new Error('NOTIFIER_MODEL is not set');
  const rawMax = Number(process.env.NOTIFIER_MAX_CHARS ?? DEFAULT_MAX_CHARS);
  const maxChars = Number.isInteger(rawMax) && rawMax > 0 ? rawMax : DEFAULT_MAX_CHARS;

  const critical = input.findings.filter((f) => f.severity === 'critical').length;
  const headline =
    input.findings.length === 0
      ? `PR #${input.pr}: no findings`
      : `PR #${input.pr}: ${input.findings.length} finding(s), ${critical} critical`;

  if (input.findings.length === 0) {
    return { pr: input.pr, headline, summary: '', critical, model };
  }

  const result = await llm.complete({
    model,
    messages: [
      {
        role: 'system',
        content: 'Summarise these code-review findings in two sentences for a chat message.',
      },
      {
        role: 'user',
        content: input.findings.map((f) => `[${f.severity}] ${f.title}`).join('\n'),
      },
    ],
  });

  const text = result.text.trim();
  const summary = text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text;
  return { pr: input.pr, headline, summary, critical, model };
}
