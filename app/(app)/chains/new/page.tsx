import Link from "next/link"
import { redirect } from "next/navigation"
import { requireSession } from "@/lib/dal"
import { isDemoUser } from "@/lib/demo"
import { listChainPrompts } from "@/lib/queries/chains"
import { ChainBuilder } from "@/components/chains/ChainBuilder"

export default async function NewChainPage() {
  const user = await requireSession()
  if (isDemoUser(user)) redirect("/chains")
  const prompts = await listChainPrompts(user.id)

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">New chain</h1>
        <p className="mt-1 text-muted-foreground">Choose prompts from your library in the order they should run.</p>
      </div>
      {prompts.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Your library is empty.{" "}
          <Link href="/prompts/new" className="underline">
            Add a prompt
          </Link>{" "}
          first.
        </p>
      ) : (
        <ChainBuilder prompts={prompts} />
      )}
    </div>
  )
}
