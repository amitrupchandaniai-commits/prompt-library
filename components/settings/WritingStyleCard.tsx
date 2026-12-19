"use client"

import { useActionState, useEffect, useState, useTransition } from "react"
import Link from "next/link"
import { Lock } from "lucide-react"
import { toast } from "sonner"
import { deleteWritingStyle, saveWritingStyle } from "@/app/(app)/settings/style-actions"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { MAX_SAMPLE_CHARS, MAX_SAMPLES } from "@/lib/writing-style"

export type WritingStyleCardProps = {
  isPro: boolean
  isDemo: boolean
  style: { samples: string[]; profile: string } | null
}

const limit = MAX_SAMPLE_CHARS.toLocaleString("en-US")

export function WritingStyleCard({ isPro, isDemo, style }: WritingStyleCardProps) {
  const [state, formAction, isSaving] = useActionState(saveWritingStyle, undefined)
  const [isDeleting, startDelete] = useTransition()
  const [samples, setSamples] = useState<string[]>(() =>
    Array.from({ length: MAX_SAMPLES }, (_, i) => style?.samples[i] ?? "")
  )

  useEffect(() => {
    if (state?.saved) toast.success("Style profile saved")
  }, [state])

  function remove() {
    if (!confirm("Delete your writing samples and style profile? This can't be undone.")) return
    startDelete(async () => {
      const { error } = await deleteWritingStyle()
      if (error) return void toast.error(error)
      setSamples(Array.from({ length: MAX_SAMPLES }, () => ""))
      toast.success("Writing style deleted")
    })
  }

  const canEdit = isPro && !isDemo

  return (
    <Card id="writing-style" className="scroll-mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          My writing style
          <Badge variant="outline">Pro</Badge>
        </CardTitle>
        <CardDescription>
          Paste up to {MAX_SAMPLES} samples of your own writing. AI turns them into a short style profile, which the
          &quot;Write in my style&quot; switch adds in Prompt Builder and Prompt Improver. Only you can read your
          samples and profile.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {style && (
          <div className="space-y-1 rounded-md border bg-muted/40 p-3">
            <p className="font-medium">Your style profile</p>
            <p className="whitespace-pre-wrap text-muted-foreground">{style.profile}</p>
          </div>
        )}

        {canEdit ? (
          <form action={formAction} className="space-y-4">
            {samples.map((value, i) => (
              <div key={i} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <Label htmlFor={`sample${i + 1}`}>
                    Sample {i + 1}
                    {i > 0 && <span className="font-normal text-muted-foreground"> (optional)</span>}
                  </Label>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {value.length.toLocaleString("en-US")} / {limit}
                  </span>
                </div>
                <Textarea
                  id={`sample${i + 1}`}
                  name={`sample${i + 1}`}
                  rows={4}
                  maxLength={MAX_SAMPLE_CHARS}
                  required={i === 0}
                  value={value}
                  onChange={(e) => setSamples((prev) => prev.map((s, j) => (j === i ? e.target.value : s)))}
                  placeholder={i === 0 ? "An email, post or note you wrote yourself" : undefined}
                />
              </div>
            ))}

            {state?.error && <p className="text-destructive">{state.error}</p>}

            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" disabled={isSaving || isDeleting}>
                {isSaving ? "Writing your profile…" : style ? "Save and rewrite profile" : "Save and write profile"}
              </Button>
              {style && (
                <Button type="button" variant="outline" disabled={isSaving || isDeleting} onClick={remove}>
                  {isDeleting ? "Deleting…" : "Delete"}
                </Button>
              )}
            </div>
            <p className="text-muted-foreground">Saving counts as one AI run.</p>
          </form>
        ) : isDemo ? (
          <p className="text-muted-foreground">Not available in the demo account.</p>
        ) : (
          <div className="space-y-3">
            <p className="flex items-center gap-1.5 text-muted-foreground">
              <Lock className="size-3.5" aria-hidden />
              <span>
                A Pro feature.{" "}
                <Link href="/pricing" className="text-primary underline underline-offset-4">
                  See Pricing
                </Link>
              </span>
            </p>
            {style && (
              <Button type="button" variant="outline" disabled={isDeleting} onClick={remove}>
                {isDeleting ? "Deleting…" : "Delete my samples and profile"}
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
