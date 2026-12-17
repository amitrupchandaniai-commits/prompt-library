import type { Edition } from "./plans"

export type EntitlementRow = { pack_id: string | null; edition: string; expires_at: string | null }

/** For deciding what to show. What can be read is decided by row-level security. */
export function summarizeAccess(rows: EntitlementRow[], now = new Date()) {
  const active = rows.filter((r) => !r.expires_at || new Date(r.expires_at) > now)
  const owned = new Map<string, Edition>()
  for (const row of active) {
    if (row.pack_id && owned.get(row.pack_id) !== "kit") owned.set(row.pack_id, row.edition === "kit" ? "kit" : "core")
  }
  return { isPro: active.some((r) => r.pack_id === null), owned }
}

/**
 * Whether the user has this prompt by owning it, through Pro or as a free
 * sample. The admin can read prompts they don't have, to preview a pack.
 */
export function hasPackPrompt(
  prompt: { section: string; is_free_sample: boolean },
  access: { owned: Edition | undefined; isPro: boolean; isPublished: boolean }
): boolean {
  return (
    access.owned === "kit" ||
    (access.owned === "core" && prompt.section === "core") ||
    (access.isPublished && (access.isPro || prompt.is_free_sample))
  )
}

type Prices = { core_price_cents: number; kit_price_cents: number | null }

/** Null if it isn't for sale to this user. Core owners pay only the difference for the kits. */
export function priceFor(pack: Prices, edition: Edition, owned: Edition | undefined): number | null {
  if (owned === "kit" || owned === edition) return null
  if (edition === "core") return pack.core_price_cents
  if (pack.kit_price_cents === null) return null
  return owned === "core" ? pack.kit_price_cents - pack.core_price_cents : pack.kit_price_cents
}
