"use client"

import { useTransition } from "react"
import { Trash2 } from "lucide-react"
import { toast } from "sonner"
import { deleteTechnique } from "@/app/(app)/prompt-scout/actions"
import { Button } from "@/components/ui/button"

export function DeleteTechniqueButton({ id, name }: { id: string; name: string }) {
  const [isPending, startTransition] = useTransition()

  return (
    <Button
      variant="ghost"
      size="icon-sm"
      disabled={isPending}
      aria-label={`Delete ${name}`}
      onClick={() => {
        if (!confirm(`Delete "${name}"? Prompt Scout can add it again if another article describes it.`)) return
        startTransition(async () => {
          const { error } = await deleteTechnique(id)
          if (error) toast.error(error)
          else toast.success("Technique deleted")
        })
      }}
    >
      <Trash2 className="size-4" />
    </Button>
  )
}
