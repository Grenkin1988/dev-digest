import type { ChatMessage, LLMProvider } from '@devdigest/shared';
import { BriefModelOutput } from './types.js';

export interface GenerateBriefInput {
  llm: LLMProvider;
  model: string;
  messages: ChatMessage[];
  maxTokens: number;
  sessionId?: string;
}

export interface GenerateBriefResult {
  output: BriefModelOutput;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  /** Always 1: the brief never re-sends the prompt on a schema failure. */
  attempts: number;
}

/**
 * Exactly one structured LLM call with `maxRetries: 0`. A provider or schema
 * error propagates to the caller. No I/O beyond the injected provider.
 */
export async function generateBrief(input: GenerateBriefInput): Promise<GenerateBriefResult> {
  const res = await input.llm.completeStructured<BriefModelOutput>({
    model: input.model,
    schema: BriefModelOutput,
    schemaName: 'BriefModelOutput',
    messages: input.messages,
    maxRetries: 0,
    maxTokens: input.maxTokens,
    ...(input.sessionId ? { sessionId: input.sessionId } : {}),
  });
  return {
    output: res.data,
    tokensIn: res.tokensIn,
    tokensOut: res.tokensOut,
    costUsd: res.costUsd,
    attempts: 1,
  };
}
