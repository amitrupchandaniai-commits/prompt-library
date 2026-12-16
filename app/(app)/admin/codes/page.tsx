import { CodeBatchForm } from "@/components/billing/CodeBatchForm"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { EDITION_LABELS } from "@/lib/billing/plans"
import { requireAdmin } from "@/lib/dal"
import { createServiceClient } from "@/lib/supabase/service"

const CHANNEL_LABELS: Record<string, string> = { etsy: "Etsy", gumroad: "Gumroad", other: "Other" }

export default async function UnlockCodesPage() {
  await requireAdmin()
  // Codes aren't readable through row-level security, even by the admin.
  const supabase = createServiceClient()
  const [packs, batches] = await Promise.all([
    supabase.from("packs").select("id, name, kit_price_cents").order("sort_order").order("name"),
    supabase.rpc("unlock_code_batch_summary"),
  ])
  if (packs.error) throw packs.error
  if (batches.error) throw batches.error

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Unlock codes</h1>
        <p className="mt-1 text-muted-foreground">
          Single-use codes to send to Etsy and Gumroad buyers. They enter them on the Redeem Code page.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">New batch</CardTitle>
        </CardHeader>
        <CardContent>
          {packs.data.length === 0 ? (
            <p className="text-muted-foreground">Load a pack first. See docs/PACKS_AND_BILLING.md.</p>
          ) : (
            <CodeBatchForm
              packs={packs.data.map((p) => ({ id: p.id, name: p.name, hasKits: p.kit_price_cents !== null }))}
            />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Batches</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {batches.data.length === 0 && <p className="text-muted-foreground">No codes yet.</p>}
          {batches.data.map((batch) => (
            <div key={batch.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
              <div>
                <p className="flex items-center gap-2 font-medium">
                  {batch.label}
                  <Badge variant="outline">{CHANNEL_LABELS[batch.channel] ?? batch.channel}</Badge>
                </p>
                <p className="text-xs text-muted-foreground">
                  {batch.pack_name}, {EDITION_LABELS[batch.edition === "kit" ? "kit" : "core"].toLowerCase()} ·{" "}
                  {new Date(batch.created_at).toLocaleDateString("en-GB", { dateStyle: "medium" })}
                </p>
              </div>
              <span className="text-muted-foreground">
                {batch.used} of {batch.total} used
              </span>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  )
}
