import * as z from "zod"

export const MIN_CHAIN_STEPS = 2
export const MAX_CHAIN_STEPS = 5

export const ChainSchema = z.object({
  name: z.string().trim().min(1, "Give the chain a name").max(120),
  description: z.string().trim().max(500, "Descriptions can be up to 500 characters").default(""),
  steps: z
    .array(
      z.object({
        promptId: z.uuid("Choose a prompt for every step"),
        /** The {{VARIABLE}} the previous answer fills. Null: it's added after the prompt. */
        inputVariable: z
          .string()
          .regex(/^[A-Z0-9_]{1,100}$/)
          .nullable(),
      })
    )
    .min(MIN_CHAIN_STEPS, `A chain needs at least ${MIN_CHAIN_STEPS} steps`)
    .max(MAX_CHAIN_STEPS, `A chain can have up to ${MAX_CHAIN_STEPS} steps`)
    // Nothing comes before the first step.
    .transform((steps) => steps.map((step, i) => (i === 0 ? { ...step, inputVariable: null } : step))),
})

/** What a chain is started with. Same limits as a test case's inputs. */
export const ChainInputSchema = z.object({
  inputValues: z.record(z.string().max(100), z.string().max(8000, "Inputs can be up to 8,000 characters")).default({}),
  inputText: z.string().trim().max(8000, "Inputs can be up to 8,000 characters").default(""),
})

export type ChainInput = z.infer<typeof ChainInputSchema>
