import Link from "next/link"
import { requireSession } from "@/lib/dal"
import { formatUsd } from "@/lib/billing/plans"
import { getBilling } from "@/lib/queries/billing"
import { listPacks } from "@/lib/queries/packs"
import { Badge } from "@/components/ui/badge"
import { buttonVariants } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

export default async function PacksPage() {
  const user = await requireSession()
  const [packs, billing] = await Promise.all([listPacks(), getBilling(user)])

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Packs</h1>
        <p className="mt-1 text-muted-foreground">
          Sets of ready-made prompts. Buy one to keep it for good, or get them all with{" "}
          <Link href="/pricing" className="text-primary underline underline-offset-4">
            Pro
          </Link>
          . Have a code?{" "}
          <Link href="/redeem" className="text-primary underline underline-offset-4">
            Redeem it
          </Link>
          .
        </p>
      </div>

      {packs.length === 0 ? (
        <p className="text-sm text-muted-foreground">No packs yet. Check back soon.</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {packs.map((pack) => {
            const unlocked = billing.owned.has(pack.id) || (billing.isPro && pack.is_published)
            return (
              <Card key={pack.id}>
                <CardHeader>
                  <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                    {pack.name}
                    {unlocked && <Badge>Unlocked</Badge>}
                    {!pack.is_published && <Badge variant="outline">Draft</Badge>}
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex flex-1 flex-col gap-3">
                  {pack.description && <p className="line-clamp-3 text-muted-foreground">{pack.description}</p>}
                  <p className="text-muted-foreground">
                    {pack.counts.core} prompts
                    {pack.counts.kit > 0 && `, plus ${pack.counts.kit} in workflow kits`}
                  </p>
                  <div className="mt-auto flex items-center justify-between pt-1">
                    <span className="font-medium">{unlocked ? "" : `From ${formatUsd(pack.core_price_cents)}`}</span>
                    <Link href={`/packs/${pack.slug}`} className={buttonVariants({ size: "sm", variant: "secondary" })}>
                      {unlocked ? "Open" : "See free samples"}
                    </Link>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
