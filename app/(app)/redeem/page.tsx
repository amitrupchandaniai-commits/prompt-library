import { RedeemForm } from "@/components/billing/RedeemForm"
import { Card, CardContent } from "@/components/ui/card"
import { requireSession } from "@/lib/dal"
import { isDemoUser } from "@/lib/demo"

export default async function RedeemPage() {
  const isDemo = isDemoUser(await requireSession())
  return (
    <div className="mx-auto max-w-md space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Redeem a code</h1>
        <p className="mt-1 text-muted-foreground">
          {isDemo
            ? "The demo account can't redeem codes. Create your own free account first."
            : "Bought a pack on Etsy or Gumroad? Enter the code you received. Each code works once and unlocks the pack for this account."}
        </p>
      </div>
      <Card>
        <CardContent>
          <RedeemForm disabled={isDemo} />
        </CardContent>
      </Card>
    </div>
  )
}
