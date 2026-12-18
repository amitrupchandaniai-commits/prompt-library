import Link from "next/link"
import { notFound } from "next/navigation"
import { buyPack } from "@/app/(app)/billing-actions"
import { BillingForm } from "@/components/billing/BillingForm"
import { Notice } from "@/components/billing/Notice"
import { LegalNote } from "@/components/legal/LegalLinks"
import { PackPromptCard } from "@/components/packs/PackPromptCard"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { hasPackPrompt, priceFor } from "@/lib/billing/access"
import { EDITION_LABELS, formatUsd, type Edition } from "@/lib/billing/plans"
import { requireSession } from "@/lib/dal"
import { getBilling } from "@/lib/queries/billing"
import { isDemoUser } from "@/lib/demo"
import { needsImproving } from "@/lib/feedback"
import { getMyPackVotes, getPackFeedback } from "@/lib/queries/feedback"
import { getPack } from "@/lib/queries/packs"

const EDITIONS: Edition[] = ["core", "kit"]

export default async function PackPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ checkout?: string; redeemed?: string }>
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams])
  const user = await requireSession()
  const [pack, billing] = await Promise.all([getPack(slug), getBilling(user)])
  if (!pack) notFound()
  // Feedback totals come back for the admin only.
  const [myVotes, feedback] = await Promise.all([getMyPackVotes(user.id), getPackFeedback(pack.id)])
  const flagged = pack.prompts.filter((p) => needsImproving(feedback.get(p.id)))

  const owned = billing.owned.get(pack.id)
  const hasPro = billing.isPro && pack.is_published
  const access = { owned, isPro: billing.isPro, isPublished: pack.is_published }
  const locked = pack.counts.core + pack.counts.kit - pack.prompts.filter((p) => hasPackPrompt(p, access)).length
  const offers = hasPro
    ? []
    : EDITIONS.flatMap((edition) => {
        const price = priceFor(pack, edition, owned)
        if (price === null || (edition === "kit" && pack.counts.kit === 0)) return []
        return [{ edition, price }]
      })

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">
          {pack.name}
          {hasPro ? <Badge>Included in Pro</Badge> : owned && <Badge>{EDITION_LABELS[owned]}</Badge>}
          {!pack.is_published && <Badge variant="outline">Draft</Badge>}
        </h1>
        {pack.description && <p className="mt-1 text-muted-foreground">{pack.description}</p>}
      </div>

      {query.redeemed && owned && <Notice>Code accepted. This pack is yours to keep.</Notice>}
      {query.checkout === "success" && (
        <Notice>
          Thank you! New prompts unlock as soon as Stripe confirms the payment, usually within a few seconds. If you
          don&apos;t see them yet, refresh this page.
        </Notice>
      )}

      {offers.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {owned ? "Add the workflow kits" : `Unlock ${locked} more prompt${locked === 1 ? "" : "s"}`}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              {offers.map(({ edition, price }) => (
                <div key={edition} className="space-y-2 rounded-md border p-4">
                  <p className="font-medium">{EDITION_LABELS[edition]}</p>
                  <p className="text-muted-foreground">
                    {edition === "core"
                      ? `${pack.counts.core} prompts`
                      : `${owned ? "" : `${pack.counts.core} prompts and `}${pack.counts.kit} workflow kit prompts`}
                  </p>
                  <p className="text-xl font-semibold">{formatUsd(price)}</p>
                  {billing.canBuy ? (
                    <BillingForm
                      action={buyPack}
                      fields={{ slug: pack.slug, edition }}
                      label={`Buy for ${formatUsd(price)}`}
                      variant={edition === "kit" ? "default" : "outline"}
                    />
                  ) : (
                    <p className="text-muted-foreground">
                      {billing.isDemo ? "Not available in the demo account" : "Buying opens soon"}
                    </p>
                  )}
                </div>
              ))}
            </div>
            <p className="text-muted-foreground">
              One payment, yours to keep. Or get every pack with{" "}
              <Link href="/pricing" className="text-primary underline underline-offset-4">
                Pro
              </Link>
              . Start Pro within 30 days of buying a pack here and its price comes off.
            </p>
            <LegalNote />
            {billing.isTestMode && billing.canBuy && (
              <p className="text-muted-foreground">
                Stripe test mode: no real money is taken, and only the admin can buy.
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {flagged.length > 0 && (
        <Notice>
          Needs improving:{" "}
          {flagged.map((p, i) => (
            <span key={p.id}>
              {i > 0 && ", "}
              <a href={`#${p.id}`} className="underline underline-offset-4">
                {p.title}
              </a>
            </span>
          ))}
        </Notice>
      )}

      {EDITIONS.map((section) => {
        const prompts = pack.prompts.filter((p) => p.section === section)
        if (prompts.length === 0) return null
        const samplesOnly = prompts.length < pack.counts[section]
        return (
          <section key={section} className="space-y-4">
            <h2 className="text-lg font-semibold">
              {section === "core" ? "Prompts" : "Workflow kits"}
              {samplesOnly && ": free samples"}
            </h2>
            {prompts.map((prompt) => (
              <PackPromptCard
                key={prompt.id}
                prompt={prompt}
                myVote={myVotes.get(prompt.id)}
                canRate={!isDemoUser(user) && hasPackPrompt(prompt, access)}
                feedback={feedback.get(prompt.id)}
              />
            ))}
          </section>
        )
      })}
    </div>
  )
}
