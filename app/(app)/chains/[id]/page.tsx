import Link from "next/link"
import { notFound } from "next/navigation"
import { requireSession } from "@/lib/dal"
import { isDemoUser } from "@/lib/demo"
import { chainProblem, currentChainVersion } from "@/lib/chains/chain"
import { getChain, listChainTestCases, listChainTestRuns } from "@/lib/queries/chains"
import { ChainRunner } from "@/components/chains/ChainRunner"
import { ChainTests } from "@/components/chains/ChainTests"
import { DeleteChainButton } from "@/components/chains/DeleteChainButton"
import { buttonVariants } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

// Running and testing are Server Actions on this page, and a chain's steps run one after another.
export const maxDuration = 300

export default async function ChainPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const user = await requireSession()
  const chain = await getChain(user.id, id)
  if (!chain) notFound()

  const [cases, runs] = await Promise.all([listChainTestCases(user.id, id), listChainTestRuns(user.id, id)])
  const readOnly = isDemoUser(user)
  const problem = chainProblem(chain.steps)

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{chain.name}</h1>
          {chain.description && <p className="mt-1 text-muted-foreground">{chain.description}</p>}
        </div>
        {!readOnly && (
          <div className="flex shrink-0 gap-2">
            <Link href={`/chains/${chain.id}/edit`} className={buttonVariants({ variant: "outline" })}>
              Edit
            </Link>
            <DeleteChainButton chainId={chain.id} />
          </div>
        )}
      </div>

      {problem && (
        <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {problem}
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Steps</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="space-y-3">
            {chain.steps.map((step, i) => (
              <li key={i} className="flex gap-3 text-sm">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium">
                  {i + 1}
                </span>
                <div className="min-w-0">
                  {step.promptId ? (
                    <Link href={`/prompts/${step.promptId}`} className="font-medium hover:underline">
                      {step.title}
                    </Link>
                  ) : (
                    <span className="font-medium text-destructive">{step.title}</span>
                  )}
                  {i > 0 && (
                    <p className="text-xs text-muted-foreground">
                      {step.inputVariable
                        ? `The answer from step ${i} replaces {{${step.inputVariable}}}`
                        : `The answer from step ${i} is added after the prompt`}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>

      <ChainRunner chainId={chain.id} steps={chain.steps} readOnly={readOnly} />
      <ChainTests
        chainId={chain.id}
        steps={chain.steps}
        currentVersion={currentChainVersion(chain.steps, runs[0])}
        cases={cases}
        runs={runs}
        readOnly={readOnly}
      />
    </div>
  )
}
