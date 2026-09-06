"use client"

import { useTransition } from "react"
import { Check } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { saveGalleryPrompt } from "@/app/(app)/explore/actions"

export function SaveToLibraryButton({
  galleryPromptId,
  alreadySaved,
}: {
  galleryPromptId: string
  alreadySaved: boolean
}) {
  const [isPending, startTransition] = useTransition()

  function save() {
    startTransition(async () => {
      try {
        await saveGalleryPrompt(galleryPromptId)
        toast.success("Saved to your prompts")
      } catch {
        toast.error("Could not save this prompt. Please try again.")
      }
    })
  }

  return (
    <Button variant={alreadySaved ? "ghost" : "secondary"} disabled={alreadySaved || isPending} onClick={save}>
      {alreadySaved ? (
        <>
          <Check className="size-4" />
          Saved to your prompts
        </>
      ) : isPending ? (
        "Saving…"
      ) : (
        "Save to my prompts"
      )}
    </Button>
  )
}
