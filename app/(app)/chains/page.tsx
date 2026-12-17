import Link from "next/link"
import { requireSession } from "@/lib/dal"
import { DEMO_CHAINS_LOCKED_MESSAGE, isDemoUser } from "@/lib/demo"
import { listChains } from "@/lib/queries/chains"
import { buttonVariants } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

export default async function ChainsPage() {
  const user = await requireSession()
  const chains = await listChains(user.id)
  const readOnly = isDemoUser(user)

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Prompt Chains</h1>
          <p className="mt-1 text-muted-foreground">Link prompts so each answer feeds the next one.</p>
        </div>
        {!readOnly && (
          <Link href="/chains/new" className={buttonVariants()}>
            New chain
          </Link>
        )}
      </div>

      {chains.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {readOnly ? DEMO_CHAINS_LOCKED_MESSAGE : "You haven't created any chains yet."}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {chains.map((chain) => (
            <Link key={chain.id} href={`/chains/${chain.id}`}>
              <Card className="h-full hover:bg-accent/50">
                <CardHeader>
                  <CardTitle className="text-base">{chain.name}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {chain.description && (
                    <p className="line-clamp-2 text-sm text-muted-foreground">{chain.description}</p>
                  )}
                  <ol className="list-inside list-decimal text-xs text-muted-foreground">
                    {chain.stepTitles.map((title, i) => (
                      <li key={i} className="truncate">
                        {title}
                      </li>
                    ))}
                  </ol>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
