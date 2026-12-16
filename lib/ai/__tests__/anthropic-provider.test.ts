import { afterEach, describe, expect, it, vi } from "vitest"
import * as z from "zod"
import { AIOutputError } from "@/lib/ai/types"

const create = vi.hoisted(() => vi.fn())
vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = { create }
  },
}))
import { AnthropicProvider } from "@/lib/ai/anthropic-provider"

const reply = (text: string, stop_reason = "end_turn") => ({
  content: [{ type: "thinking", thinking: "" }, { type: "text", text }],
  stop_reason,
  usage: { input_tokens: 11, output_tokens: 22 },
})
const structured = { system: "s", prompt: "p", schema: z.object({ score: z.number().int().min(0).max(10) }), schemaName: "x" }

describe("AnthropicProvider", () => {
  afterEach(() => create.mockReset())

  it("parses structured output and skips thinking blocks", async () => {
    create.mockResolvedValue(reply('{"score": 7}'))
    const result = await new AnthropicProvider("claude-sonnet-5-5").generateStructured({ ...structured, effort: "low" })
    expect(result).toMatchObject({ data: { score: 7 }, inputTokens: 11, outputTokens: 22 })
    expect(create.mock.calls[0][0].output_config).toMatchObject({ effort: "low", format: { type: "json_schema" } })
  })

  it.each(['{"score": 7', '{"score": 99}', ""])("reports the tokens used when the output is invalid: %s", async (text) => {
    create.mockResolvedValue(reply(text, "max_tokens"))
    const error = await new AnthropicProvider().generateStructured(structured).catch((e) => e)
    expect(error).toBeInstanceOf(AIOutputError)
    expect(error.usage).toMatchObject({ inputTokens: 11, outputTokens: 22 })
    // Prompt Improver matches on this wording to explain a cut-off answer.
    expect(error.message).toMatch(/failed to parse structured output/i)
  })

  it.each([["end_turn", "complete"], ["max_tokens", "max_tokens"], ["refusal", "refusal"]])(
    "maps stop reason %s to %s",
    async (from, to) => {
      create.mockResolvedValue(reply("hi", from))
      expect(await new AnthropicProvider().generateText({ prompt: "p" })).toMatchObject({ text: "hi", stopReason: to })
    }
  )
})
