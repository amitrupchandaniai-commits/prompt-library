"use client"

import { useTransition } from "react"
import { ThumbsDown, ThumbsUp } from "lucide-react"
import { toast } from "sonner"
import { ratePromptResult, undoRating } from "@/app/(app)/prompts/feedback-actions"
import { Button } from "@/components/ui/button"

/**
 * Thumbs up/down. On your own prompt each vote rates one result and they add
 * up, so pass the totals. On a pack prompt you have one vote: pass `myVote`.
 */
export function RateResult({
  libraryId,
  totals,
  myVote,
}: {
  libraryId: string
  totals?: { thumbsUp: number; thumbsDown: number }
  myVote?: boolean
}) {
  const [isPending, startTransition] = useTransition()

  function rate(isUp: boolean) {
    startTransition(async () => {
      const result = await ratePromptResult(libraryId, isUp)
      if (result.error !== undefined) {
        toast.error(result.error)
        return
      }
      const { voteId } = result
      if (!voteId) {
        toast.success("Rating removed")
        return
      }
      toast.success("Thanks, rating saved", {
        action: {
          label: "Undo",
          onClick: () =>
            startTransition(async () => {
              const { error } = await undoRating(libraryId, voteId)
              if (error) toast.error(error)
            }),
        },
      })
    })
  }

  return (
    <div role="group" aria-label="Rate the result" className="flex items-center gap-1 text-sm">
      <span className="mr-1 text-muted-foreground">Did it work?</span>
      {[true, false].map((isUp) => {
        const Icon = isUp ? ThumbsUp : ThumbsDown
        const total = isUp ? totals?.thumbsUp : totals?.thumbsDown
        return (
          <Button
            key={String(isUp)}
            variant={myVote === isUp ? "secondary" : "ghost"}
            size="sm"
            disabled={isPending}
            aria-label={`${isUp ? "Thumbs up" : "Thumbs down"}${total ? `, ${total} so far` : ""}`}
            aria-pressed={totals ? undefined : myVote === isUp}
            onClick={() => rate(isUp)}
          >
            <Icon className={myVote === isUp ? "size-4 fill-current" : "size-4"} />
            {total ? <span className="tabular-nums">{total}</span> : null}
          </Button>
        )
      })}
    </div>
  )
}
