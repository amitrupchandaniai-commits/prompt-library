import Link from "next/link"
import { startPro } from "@/app/(app)/billing-actions"
import { BillingForm } from "@/components/billing/BillingForm"
import { Notice } from "@/components/billing/Notice"
import { Badge } from "@/components/ui/badge"
import { LegalNote } from "@/components/legal/LegalLinks"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { FREE_MONTHLY_RUNS, PRO_MONTHLY_CAP_USD } from "@/lib/ai/limits"
import { couponTerms } from "@/lib/billing/credit"
import { formatUsd, PRO_PRICES, yearlyDeal, type BillingInterval } from "@/lib/billing/plans"
import { requireSession } from "@/lib/dal"
import { getBilling } from "@/lib/queries/billing"

function creditNote(cents: number, interval: BillingInterval): string {
  const terms = couponTerms(cents, interval)
  if (terms.duration === "once") return `Your pack credit takes ${formatUsd(terms.amount_off)} off the first year.`
  const months = terms.duration_in_months
  return `Your pack credit takes ${formatUsd(terms.amount_off)} off each of the first ${months} months.`
}

export default async function PricingPage({ searchParams }: { searchParams: Promise<{ checkout?: string }> }) {
  const [user, { checkout }] = await Promise.all([requireSession(), searchParams])
  const billing = await getBilling(user)
  const yearly = yearlyDeal()

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Pricing</h1>
        <p className="mt-1 text-muted-foreground">
          Pro opens every pack. You can also{" "}
          <Link href="/packs" className="text-primary underline underline-offset-4">
            buy packs one at a time
          </Link>
          .
        </p>
      </div>

      {checkout === "success" && (
        <Notice>
          {billing.isPro
            ? "Welcome to Pro! Every pack is unlocked."
            : "Thank you! Pro starts as soon as Stripe confirms the payment, usually within a few seconds. Refresh this page to see it."}
        </Notice>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Free</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xl font-semibold">$0</p>
            <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
              <li>Your own prompt library</li>
              <li>Free samples from packs</li>
              <li>{FREE_MONTHLY_RUNS} AI runs a month</li>
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Pro</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-2">
              <div>
                <p className="text-sm text-muted-foreground">Pro monthly</p>
                <p className="text-xl font-semibold">{PRO_PRICES.month.label}</p>
              </div>
              <div>
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  Pro yearly
                  <Badge>Save {yearly.savingPercent}%</Badge>
                </p>
                <p className="text-xl font-semibold">
                  {formatUsd(yearly.perMonthCents)} a month, billed yearly ({formatUsd(PRO_PRICES.year.cents)})
                </p>
                <p className="text-sm text-muted-foreground">
                  Compared with paying {formatUsd(PRO_PRICES.month.cents)} every month for a year.
                </p>
              </div>
            </div>
            <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
              <li>Every pack with its workflow kits, including new ones</li>
              <li>${PRO_MONTHLY_CAP_USD} of AI use a month, with no limit on runs</li>
              <li>Write in my style: prompts that make AI sound like you</li>
              <li>Cancel any time</li>
            </ul>
            {billing.subscription || billing.isPro ? (
              <p>
                You have a Pro subscription. Manage it in{" "}
                <Link href="/settings" className="text-primary underline underline-offset-4">
                  Settings
                </Link>
                .
              </p>
            ) : billing.canBuy ? (
              <div className="space-y-3">
                {(["year", "month"] as const).map((interval) => (
                  <div key={interval} className="space-y-1">
                    <BillingForm
                      action={startPro}
                      fields={{ interval }}
                      label={`Start Pro, ${PRO_PRICES[interval].label}`}
                      variant={interval === "year" ? "default" : "outline"}
                    />
                    {billing.credit && (
                      <p className="text-muted-foreground">{creditNote(billing.credit.cents, interval)}</p>
                    )}
                  </div>
                ))}
                {billing.isTestMode && (
                  <p className="text-muted-foreground">
                    Stripe test mode: no real money is taken, and only the admin can buy.
                  </p>
                )}
              </div>
            ) : (
              <p className="text-muted-foreground">
                {billing.isDemo ? "Not available in the demo account" : "Opens soon"}
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <LegalNote />
    </div>
  )
}
