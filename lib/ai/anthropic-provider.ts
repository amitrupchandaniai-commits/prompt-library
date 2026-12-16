import Anthropic from "@anthropic-ai/sdk"
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod"
import { AIOutputError } from "./types"
import type {
  AIProvider,
  GenerateStructuredParams,
  GenerateStructuredResult,
  GenerateTextParams,
  GenerateTextResult,
} from "./types"

const DEFAULT_MODEL = "claude-sonnet-5"

export class AnthropicProvider implements AIProvider {
  readonly name = "anthropic" as const
  readonly model: string
  private client: Anthropic

  constructor(model: string = DEFAULT_MODEL) {
    this.model = model
    const workspaceId = process.env.ANTHROPIC_WORKSPACE_ID
    this.client = new Anthropic({
      apiKey: process.env.ANTHROPIC_API_KEY,
      // Only some Anthropic accounts (org keys tied to a specific workspace)
      // require this; harmless to omit for a plain personal API key.
      defaultHeaders: workspaceId ? { "anthropic-workspace-id": workspaceId } : undefined,
    })
  }

  async generateStructured<T>(
    params: GenerateStructuredParams<T>
  ): Promise<GenerateStructuredResult<T>> {
    const start = Date.now()

    // create() rather than parse(): parse() throws on malformed output before
    // the caller can see `usage`, so the tokens spent would go unlogged.
    const format = zodOutputFormat(params.schema)
    const response = await this.client.messages.create({
      model: this.model,
      max_tokens: params.maxTokens ?? 4096,
      system: params.system,
      messages: [{ role: "user", content: params.prompt }],
      output_config: { format, effort: params.effort },
    })

    const latencyMs = Date.now() - start

    const usage = {
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
      latencyMs,
    }
    const text = response.content
      .filter((block): block is Anthropic.TextBlock => block.type === "text")
      .map((block) => block.text)
      .join("")

    let data: T
    try {
      data = format.parse(text)
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err)
      throw new AIOutputError(
        `Failed to parse structured output (stop reason: ${response.stop_reason}): ${detail}`,
        usage
      )
    }

    return {
      data,
      provider: "anthropic",
      model: this.model,
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
      latencyMs,
    }
  }

  async generateText(params: GenerateTextParams): Promise<GenerateTextResult> {
    const start = Date.now()

    const response = await this.client.messages.create({
      model: this.model,
      max_tokens: params.maxTokens ?? 4096,
      system: params.system,
      messages: [{ role: "user", content: params.prompt }],
      output_config: params.effort ? { effort: params.effort } : undefined,
    })

    const latencyMs = Date.now() - start
    const text = response.content
      .filter((block): block is Anthropic.TextBlock => block.type === "text")
      .map((block) => block.text)
      .join("")

    return {
      text,
      stopReason:
        response.stop_reason === "max_tokens" || response.stop_reason === "refusal"
          ? response.stop_reason
          : "complete",
      provider: "anthropic",
      model: this.model,
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
      latencyMs,
    }
  }
}
