import Link from "next/link"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { CopyButton } from "@/components/prompts/CopyButton"
import { RateResult } from "@/components/prompts/RateResult"
import { buttonVariants } from "@/components/ui/button"
import { UsePromptDialog } from "@/components/prompts/UsePromptDialog"
import { needsImproving, type Feedback } from "@/lib/feedback"
import { FRAMEWORKS, isFrameworkId } from "@/lib/frameworks"
import type { PackPrompt } from "@/lib/queries/packs"
import { findTestModel } from "@/lib/validations/prompt-tests"
import { detectVariables } from "@/lib/variables"

export function PackPromptCard({
  prompt,
  myVote,
  canRate,
  feedback,
}: {
  prompt: PackPrompt
  myVote?: boolean
  canRate: boolean
  /** Everyone's feedback. Only the admin gets it, and only they can act on it. */
  feedback?: Feedback
}) {
  const libraryId = `pack:${prompt.id}`
  return (
    <Card id={prompt.id} className="scroll-mt-20">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          {prompt.title}
          {prompt.is_free_sample && <Badge variant="secondary">Free sample</Badge>}
          {prompt.framework && (
            <Badge variant="outline">
              {isFrameworkId(prompt.framework) ? FRAMEWORKS[prompt.framework].name : prompt.framework}
            </Badge>
          )}
          {prompt.test_score !== null && <Badge variant="outline">Test score {prompt.test_score}/10</Badge>}
          {needsImproving(feedback) && <Badge variant="destructive">Needs improving</Badge>}
        </CardTitle>
        {prompt.purpose && <p className="text-sm text-muted-foreground">{prompt.purpose}</p>}
      </CardHeader>
      <CardContent className="space-y-4">
        <pre className="max-h-96 overflow-auto rounded-md bg-muted/60 p-4 font-mono text-sm whitespace-pre-wrap">
          {prompt.prompt_text}
        </pre>
        <div className="flex flex-wrap items-center gap-2">
          <UsePromptDialog promptText={prompt.prompt_text} variables={detectVariables(prompt.prompt_text)} libraryId={libraryId} />
          <CopyButton text={prompt.prompt_text} libraryId={libraryId} />
          {canRate && <RateResult libraryId={libraryId} myVote={myVote} />}
        </div>
        {feedback && (
          <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
            <span>
              Everyone: {feedback.uses} use{feedback.uses === 1 ? "" : "s"}, {feedback.thumbsUp} up, {feedback.thumbsDown} down
            </span>
            {needsImproving(feedback) && (
              <Link href={`/prompt-improver?packPromptId=${prompt.id}`} className={buttonVariants({ size: "sm" })}>
                Improve with AI
              </Link>
            )}
          </div>
        )}
        {prompt.example_input && (
          <div className="text-sm">
            <p className="mb-1 font-medium">Example input</p>
            <p className="whitespace-pre-wrap text-muted-foreground">{prompt.example_input}</p>
          </div>
        )}
        {prompt.example_output && (
          <details className="text-sm">
            <summary className="cursor-pointer font-medium">
              Example output
              {prompt.best_model && ` from ${findTestModel(prompt.best_model)?.label ?? prompt.best_model}`}
            </summary>
            <div className="mt-2 max-h-96 overflow-auto rounded-md border p-4 whitespace-pre-wrap">
              {prompt.example_output}
            </div>
          </details>
        )}
        {prompt.tip && (
          <div className="text-sm">
            <p className="mb-1 font-medium">Tip</p>
            <p className="whitespace-pre-wrap text-muted-foreground">{prompt.tip}</p>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
