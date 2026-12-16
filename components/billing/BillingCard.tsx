import Link from "next/link"
import type { User } from "@supabase/supabase-js"
import { openBillingPortal } from "@/app/(app)/billing-actions"
import { BillingForm } from "@/components/billing/BillingForm"
import { Badge } from "@/components/ui/badge"
import { buttonVariants } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { getAiUsage } from "@/lib/ai/limits"
import { PRO_PRICES } from "@/lib/billing/plans"
import { getBilling } from "@/lib/queries/billing"

const formatDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { dateStyle: "long", timeZone: "UTC" })

export async function BillingCard({ user }: { user: User }) {
  const [billing, usage] = await Promise.all([getBilling(user), getAiUsage(user)])
  const { subscription } = billing

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          Plan and billing
          <Badge variant={billing.isPro ? "default" : "outline"}>
            {billing.isPro ? "Pro" : billing.isDemo ? "Demo" : "Free"}
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {subscription && (
          <p>
            {PRO_PRICES[subscription.billing_interval === "year" ? "year" : "month"].label}.{" "}
            {subscription.status === "past_due" || subscription.status === "unpaid"
              ? "Your last payment failed. Update your card to keep Pro."
              : subscription.cancels_at
                ? `Cancelled. Pro ends on ${formatDate(subscription.cancels_at)}.`
                : `Renews on ${formatDate(subscription.current_period_end)}.`}
          </p>
        )}
        <p>
          <span className="text-muted-foreground">AI use {usage?.period === "day" ? "today" : "this month"}:</span>{" "}
          {!usage
            ? "couldn't be loaded"
            : usage.runLimit !== null
              ? `${usage.runs} of ${usage.runLimit} runs ($${usage.spentUsd.toFixed(2)} of $${usage.capUsd.toFixed(2)})`
              : `$${usage.spentUsd.toFixed(2)} of $${usage.capUsd.toFixed(2)}`}
        </p>
        {subscription ? (
          <BillingForm action={openBillingPortal} label="Manage subscription" variant="outline" />
        ) : (
          !billing.isDemo && (
            <Link href="/pricing" className={buttonVariants({ variant: "outline" })}>
              See Pro
            </Link>
          )
        )}
      </CardContent>
    </Card>
  )
}
