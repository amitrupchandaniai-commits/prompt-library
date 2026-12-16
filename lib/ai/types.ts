import type { ZodType } from "zod"

export type AIProviderName = "anthropic" | "openai"

/** How much the model thinks before answering. Left out, each model uses its own default. */
export type AIEffort = "low" | "medium" | "high"

/**
 * The provider answered (and billed) but the answer didn't match the schema.
 * Carries the usage so callers can still log what was spent.
 */
export class AIOutputError extends Error {
  constructor(
    message: string,
    readonly usage: { inputTokens: number; outputTokens: number; latencyMs: number }
  ) {
    super(message)
    this.name = "AIOutputError"
  }
}

export type GenerateStructuredParams<T> = {
  system: string
  prompt: string
  schema: ZodType<T>
  schemaName: string
  maxTokens?: number
  effort?: AIEffort
}

export type GenerateStructuredResult<T> = {
  data: T
  provider: AIProviderName
  model: string
  inputTokens: number
  outputTokens: number
  latencyMs: number
}

export type GenerateTextParams = {
  system?: string
  prompt: string
  maxTokens?: number
  effort?: AIEffort
}

export type GenerateTextResult = {
  text: string
  /** Why the model stopped: "max_tokens" means cut off, "refusal" means it declined. */
  stopReason: "complete" | "max_tokens" | "refusal"
  provider: AIProviderName
  model: string
  inputTokens: number
  outputTokens: number
  latencyMs: number
}

export interface AIProvider {
  readonly name: AIProviderName
  readonly model: string
  generateStructured<T>(params: GenerateStructuredParams<T>): Promise<GenerateStructuredResult<T>>
  /** Raw text completion, no schema — for Prompt Tester, which wants a model's actual output, not a parsed shape. */
  generateText(params: GenerateTextParams): Promise<GenerateTextResult>
}
