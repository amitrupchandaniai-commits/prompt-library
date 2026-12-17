"use client"

import { Copy } from "lucide-react"
import { toast } from "sonner"
import { recordCopy } from "@/app/(app)/prompts/feedback-actions"
import { Button } from "@/components/ui/button"

export function CopyButton({
  text,
  message = "Prompt copied to clipboard",
  libraryId,
}: {
  text: string
  message?: string
  /** "prompt:<id>" or "pack:<id>": counts the copy as a use of that prompt. */
  libraryId?: string
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={async () => {
        await navigator.clipboard.writeText(text)
        toast.success(message)
        if (libraryId) void recordCopy(libraryId).catch(() => {})
      }}
    >
      <Copy className="size-4" />
      Copy
    </Button>
  )
}
