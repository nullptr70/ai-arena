export interface LlmMessage { role: 'user' | 'assistant'; content: string }
export interface LlmRequest { system: string; messages: LlmMessage[]; maxTokens: number; temperature?: number }
export interface TokenUsage { inputTokens: number; outputTokens: number; cacheHitTokens: number; reasoningTokens: number }
export interface LlmResponse extends TokenUsage { text: string; model: string; finishReason?: string }
export interface LlmClient { complete(req: LlmRequest, signal?: AbortSignal): Promise<LlmResponse> }
export const DEFAULT_MAX_TOKENS = 16000;
