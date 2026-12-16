import * as z from "zod"
import { TEST_MODELS } from "@/lib/validations/prompt-tests"

/** Same models as prompt tests. Every entry needs a rate in lib/ai/pricing.ts. */
export const AVAILABLE_MODELS = TEST_MODELS
export type TesterModelId = (typeof AVAILABLE_MODELS)[number]["model"]
export const DEFAULT_TESTER_MODEL: TesterModelId = "claude-sonnet-5-5"

/** Includes thinking tokens, which count towards a model's output limit. */
export const TESTER_MAX_TOKENS = 4096

const MODEL_IDS = AVAILABLE_MODELS.map((m) => m.model)

export const TesterInputSchema = z.object({
  promptText: z.string().trim().min(1, "Paste a prompt to test"),
  // Checked on the server: a model with no known price would be logged as free
  // and never count toward the daily cap.
  models: z
    .array(z.enum(MODEL_IDS, "Choose a model from the list"))
    .min(1, "Select at least one model")
    .transform((models) => [...new Set(models)]),
})
