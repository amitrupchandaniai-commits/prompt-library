"use client"

import { useTransition } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { deleteChain } from "@/app/(app)/chains/actions"
import { Button } from "@/components/ui/button"

export function DeleteChainButton({ chainId }: { chainId: string }) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()

  function remove() {
    if (!confirm("Delete this chain, its test cases and its score history? The prompts in it are not deleted.")) return
    startTransition(async () => {
      try {
        const result = await deleteChain(chainId)
        if (result.error) toast.error(result.error)
        else router.push("/chains")
      } catch {
        toast.error("Couldn't delete the chain. Please try again.")
      }
    })
  }

  return (
    <Button variant="outline" disabled={isPending} onClick={remove}>
      Delete
    </Button>
  )
}
