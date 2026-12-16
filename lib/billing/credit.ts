import { PRO_PRICES, type BillingInterval } from "./plans"

export const CREDIT_WINDOW_DAYS = 30

export type CreditPurchase = {
  id: string
  pack_id: string
  amount_cents: number
  status: string
  credit_used_at: string | null
  purchased_at: string
}

export type ProCredit = { purchaseIds: string[]; cents: number }

/**
 * What a recent pack buyer gets off Pro: the price of one pack, counting the
 * core pack and its later kit upgrade together. With several packs it's the
 * one they paid most for. Refunded, disputed and already-credited purchases
 * don't count. `purchases` must already be limited to one user and one Stripe
 * mode (test or live).
 */
export function findProCredit(purchases: CreditPurchase[], now = new Date()): ProCredit | null {
  const cutoff = now.getTime() - CREDIT_WINDOW_DAYS * 24 * 60 * 60 * 1000
  const byPack = new Map<string, ProCredit>()
  for (const p of purchases) {
    if (p.status !== "paid" || p.credit_used_at || new Date(p.purchased_at).getTime() < cutoff) continue
    const credit = byPack.get(p.pack_id) ?? { purchaseIds: [], cents: 0 }
    credit.purchaseIds.push(p.id)
    credit.cents += p.amount_cents
    byPack.set(p.pack_id, credit)
  }
  const best = [...byPack.values()].sort((a, b) => b.cents - a.cents)[0]
  return best && best.cents > 0 ? best : null
}

export type CouponTerms =
  | { amount_off: number; duration: "once" }
  | { amount_off: number; duration: "repeating"; duration_in_months: number }

/**
 * Yearly takes the whole credit off the first bill. Monthly spreads it, at no
 * more than $10 a month, because anything above one bill's total would be lost:
 * $29 is $9.67 off for 3 months, $49 is $9.80 off for 5.
 */
export function couponTerms(cents: number, interval: BillingInterval): CouponTerms {
  if (interval === "year") return { amount_off: Math.min(cents, PRO_PRICES.year.cents), duration: "once" }
  const months = Math.ceil(cents / 1000)
  // Rounded up, so the customer is never a cent short.
  return { amount_off: Math.ceil(cents / months), duration: "repeating", duration_in_months: months }
}
