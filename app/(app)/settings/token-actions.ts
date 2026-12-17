"use server"

import { revalidatePath } from "next/cache"
import * as z from "zod"
import { generateApiToken, hashApiToken, MAX_TOKENS_PER_USER } from "@/lib/api/tokens"
import { logAuditEvent } from "@/lib/audit"
import { requireSession } from "@/lib/dal"
import { isDemoUser } from "@/lib/demo"
import { createServiceClient } from "@/lib/supabase/service"

export type NewTokenState = { error?: string; token?: string } | undefined

const NameSchema = z.string().trim().min(1, "Give the token a name").max(60, "Use at most 60 characters")

/** The only time the token exists in readable form: only its hash is stored. */
export async function createToken(_prev: NewTokenState, formData: FormData): Promise<NewTokenState> {
  const user = await requireSession()
  if (isDemoUser(user)) return { error: "The demo account can't create access tokens." }
  const name = NameSchema.safeParse(formData.get("name"))
  if (!name.success) return { error: name.error.issues[0]?.message }

  const token = generateApiToken()
  const { data: id, error } = await createServiceClient().rpc("create_api_token", {
    p_user_id: user.id,
    p_name: name.data,
    p_token_hash: hashApiToken(token),
    p_hint: token.slice(-4),
  })
  if (error) {
    console.error("createToken failed", error)
    return { error: "Couldn't create the token. Please try again." }
  }
  if (!id) return { error: `You can have up to ${MAX_TOKENS_PER_USER} tokens. Revoke one first.` }

  await logAuditEvent({ userId: user.id, action: "api_token.created", objectType: "api_token", objectId: id, newValue: { name: name.data } })
  revalidatePath("/settings")
  return { token }
}

/** Takes effect at once: the next request with this token is refused. */
export async function revokeToken(id: string): Promise<{ error?: string }> {
  const user = await requireSession()
  if (!z.uuid().safeParse(id).success) return { error: "Token not found." }
  const { data, error } = await createServiceClient()
    .from("api_tokens")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id)
    .select("name")
  if (error) {
    console.error("revokeToken failed", error)
    return { error: "Couldn't revoke the token. Please try again." }
  }
  if (data.length > 0) {
    await logAuditEvent({ userId: user.id, action: "api_token.revoked", objectType: "api_token", objectId: id, newValue: { name: data[0].name } })
  }
  revalidatePath("/settings")
  return {}
}
