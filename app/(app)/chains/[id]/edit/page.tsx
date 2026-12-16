import { notFound, redirect } from "next/navigation"
import { requireSession } from "@/lib/dal"
import { isDemoUser } from "@/lib/demo"
import { getChain, listChainPrompts } from "@/lib/queries/chains"
import { detectVariables } from "@/lib/variables"
import { ChainBuilder } from "@/components/chains/ChainBuilder"

export default async function EditChainPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const user = await requireSession()
  if (isDemoUser(user)) redirect("/chains")

  const [chain, active] = await Promise.all([getChain(user.id, id), listChainPrompts(user.id)])
  if (!chain) notFound()

  // An archived prompt already in the chain stays in it.
  const prompts = [...active]
  for (const step of chain.steps) {
    if (step.promptId && !prompts.some((p) => p.id === step.promptId)) {
      prompts.push({ id: step.promptId, title: step.title, variables: detectVariables(step.promptText) })
    }
  }
  // A link to a variable the prompt no longer has goes back to "after the prompt".
  const steps = chain.steps.map(({ promptId, promptText, inputVariable }) => ({
    promptId,
    inputVariable: inputVariable && detectVariables(promptText).includes(inputVariable) ? inputVariable : null,
  }))

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Edit chain</h1>
      <ChainBuilder
        prompts={prompts}
        chain={{ id: chain.id, name: chain.name, description: chain.description, steps }}
      />
    </div>
  )
}
