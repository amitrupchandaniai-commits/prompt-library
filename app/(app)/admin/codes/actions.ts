"use server"

import { revalidatePath } from "next/cache"
import * as z from "zod"
import { logAuditEvent } from "@/lib/audit"
import { generateUnlockCode, hashUnlockCode } from "@/lib/billing/codes"
import { requireAdmin } from "@/lib/dal"
import { createServiceClient } from "@/lib/supabase/service"

const BatchSchema = z.object({
  label: z.string().trim().min(1, "Give the batch a name").max(120),
  channel: z.enum(["etsy", "gumroad", "other"], "Choose where the codes will be sold"),
  packId: z.uuid("Choose a pack"),
  edition: z.enum(["core", "kit"], "Choose an edition"),
  quantity: z.coerce.number().int().min(1, "Make at least 1 code").max(500, "Make at most 500 codes at a time"),
})

export type CodeBatchState = { error?: string; label?: string; codes?: string[] } | undefined

/** The only time the codes exist in readable form: only their hashes are stored. */
export async function createCodeBatch(_prev: CodeBatchState, formData: FormData): Promise<CodeBatchState> {
  const user = await requireAdmin()
  const parsed = BatchSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form and try again." }
  const { label, channel, packId, edition, quantity } = parsed.data

  const codes = Array.from({ length: quantity }, generateUnlockCode)
  const { data: batchId, error } = await createServiceClient().rpc("create_unlock_codes", {
    p_label: label,
    p_channel: channel,
    p_pack_id: packId,
    p_edition: edition,
    p_created_by: user.id,
    p_code_hashes: codes.map(hashUnlockCode),
  })
  if (error) {
    console.error("createCodeBatch failed", error)
    return { error: "Couldn't create the codes. Please try again." }
  }

  await logAuditEvent({
    userId: user.id,
    action: "unlock_codes.created",
    objectType: "unlock_code_batch",
    objectId: batchId,
    newValue: { label, channel, edition, quantity },
  })
  revalidatePath("/admin/codes")
  return { label, codes }
}
