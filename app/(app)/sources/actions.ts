"use server"

import { revalidatePath } from "next/cache"
import * as z from "zod"
import { requireAdmin } from "@/lib/dal"
import { createClient } from "@/lib/supabase/server"
import { logAuditEvent } from "@/lib/audit"
import { discoverSource, type FoundSource } from "@/lib/scout/discover"
import { assertSafePublicUrl, UnsafeUrlError } from "@/lib/security/safe-url"

const MAX_AT_ONCE = 10

const NewSourcesSchema = z
  .array(
    z.object({
      name: z.string().trim().min(1, "Give every source a name").max(200),
      url: z.url("Enter a valid URL").max(2000),
      type: z.enum(["rss", "web"]),
    })
  )
  .min(1, "Choose at least one source")
  .max(MAX_AT_ONCE)

const TrustSchema = z.number("Enter a trust score from 0 to 100").int().min(0).max(100)

export type FindResult = { input: string; source?: FoundSource; error?: string }

/** Looks up what each pasted address offers. Saves nothing. */
export async function findSources(addresses: string): Promise<{ results: FindResult[] } | { error: string }> {
  await requireAdmin()
  const inputs = [...new Set(String(addresses).split(/\s+/).filter(Boolean))]
  if (inputs.length === 0) return { error: "Paste at least one address." }
  if (inputs.length > MAX_AT_ONCE) return { error: `Paste at most ${MAX_AT_ONCE} addresses at a time.` }

  const supabase = await createClient()
  const { data: existing } = await supabase.from("sources").select("url")
  const taken = new Set((existing ?? []).map((source) => source.url))

  const results = await Promise.all(
    inputs.map(async (input): Promise<FindResult> => {
      try {
        const source = await discoverSource(input)
        if (taken.has(source.url)) return { input, error: "Already in your sources." }
        // Two addresses on one site can lead to the same feed.
        taken.add(source.url)
        return { input, source }
      } catch (err) {
        return { input, error: err instanceof Error ? err.message : "Couldn't check this address." }
      }
    })
  )
  return { results }
}

export async function addSources(
  sources: { name: string; url: string; type: "rss" | "web" }[],
  trustScore: number
): Promise<{ added: number } | { error: string }> {
  const user = await requireAdmin()
  const parsed = NewSourcesSchema.safeParse(sources)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the sources and try again." }
  const trust = TrustSchema.safeParse(trustScore)
  if (!trust.success) return { error: "Enter a trust score from 0 to 100" }

  // SSRF guard: the scout fetches these URLs server-side, so each must be https
  // and resolve only to public addresses. Re-checked at fetch time too
  // (lib/scout/rss.ts), since DNS can change after the source is saved.
  for (const source of parsed.data) {
    try {
      await assertSafePublicUrl(source.url)
    } catch (err) {
      if (err instanceof UnsafeUrlError) return { error: `${source.name}: ${err.message}` }
      throw err
    }
  }

  const supabase = await createClient()
  const { data: existing } = await supabase
    .from("sources")
    .select("url")
    .in("url", parsed.data.map((source) => source.url))
  const taken = new Set((existing ?? []).map((source) => source.url))
  const fresh = parsed.data.filter((source) => !taken.has(source.url))
  if (fresh.length === 0) return { error: "These are already in your sources." }

  const { error } = await supabase.from("sources").insert(fresh.map((source) => ({ ...source, trust_score: trust.data })))
  if (error) {
    console.error("addSources failed", error)
    return { error: "Couldn't add these sources. Please try again." }
  }

  for (const source of fresh) {
    await logAuditEvent({
      userId: user.id,
      action: "source.created",
      objectType: "source",
      newValue: { name: source.name, url: source.url },
    })
  }

  revalidatePath("/sources")
  return { added: fresh.length }
}

export async function toggleSourceEnabled(sourceId: string, enabled: boolean) {
  const user = await requireAdmin()
  const supabase = await createClient()

  const { error } = await supabase.from("sources").update({ enabled }).eq("id", sourceId)
  if (error) throw new Error("Could not update this source")

  await logAuditEvent({
    userId: user.id,
    action: enabled ? "source.enabled" : "source.disabled",
    objectType: "source",
    objectId: sourceId,
  })

  revalidatePath("/sources")
}

export async function deleteSource(sourceId: string) {
  const user = await requireAdmin()
  const supabase = await createClient()

  const { error } = await supabase.from("sources").delete().eq("id", sourceId)
  if (error) throw new Error("Could not delete this source")

  await logAuditEvent({
    userId: user.id,
    action: "source.deleted",
    objectType: "source",
    objectId: sourceId,
  })

  revalidatePath("/sources")
}
