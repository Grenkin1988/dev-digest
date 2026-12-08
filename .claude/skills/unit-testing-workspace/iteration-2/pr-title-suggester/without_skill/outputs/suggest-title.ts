import type { LLMProvider } from '@devdigest/shared';

export const MAX_TITLE_LENGTH = 72;

export function normalizeTitle(raw: string): string {
  const firstLine = raw.split('\n').find((l) => l.trim().length > 0) ?? '';
  const cleaned = firstLine
    .trim()
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/\.$/, '')
    .replace(/\s+/g, ' ');
  if (cleaned.length <= MAX_TITLE_LENGTH) return cleaned;
  return cleaned.slice(0, MAX_TITLE_LENGTH - 1).trimEnd() + '…';
}

export async function suggestPrTitle(
  llm: LLMProvider,
  model: string,
  diffSummary: string,
  fallback: string,
): Promise<{ title: string; source: 'llm' | 'fallback' }> {
  if (diffSummary.trim().length === 0) {
    return { title: normalizeTitle(fallback), source: 'fallback' };
  }
  try {
    const res = await llm.complete({
      model,
      temperature: 0,
      maxTokens: 60,
      messages: [
        { role: 'system', content: 'Write a concise conventional-commit style PR title.' },
        { role: 'user', content: diffSummary },
      ],
    });
    const title = normalizeTitle(res.text);
    if (title.length === 0) return { title: normalizeTitle(fallback), source: 'fallback' };
    return { title, source: 'llm' };
  } catch {
    return { title: normalizeTitle(fallback), source: 'fallback' };
  }
}
