import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { CopyButton } from "@/components/prompts/CopyButton"
import { UsePromptDialog } from "@/components/prompts/UsePromptDialog"
import { FRAMEWORKS, isFrameworkId } from "@/lib/frameworks"
import type { PackPrompt } from "@/lib/queries/packs"
import { detectVariables } from "@/lib/variables"

export function PackPromptCard({ prompt }: { prompt: PackPrompt }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          {prompt.title}
          {prompt.is_free_sample && <Badge variant="secondary">Free sample</Badge>}
          {prompt.framework && (
            <Badge variant="outline">
              {isFrameworkId(prompt.framework) ? FRAMEWORKS[prompt.framework].name : prompt.framework}
            </Badge>
          )}
        </CardTitle>
        {prompt.purpose && <p className="text-sm text-muted-foreground">{prompt.purpose}</p>}
      </CardHeader>
      <CardContent className="space-y-4">
        <pre className="max-h-96 overflow-auto rounded-md bg-muted/60 p-4 font-mono text-sm whitespace-pre-wrap">
          {prompt.prompt_text}
        </pre>
        <div className="flex flex-wrap items-center gap-2">
          <UsePromptDialog promptText={prompt.prompt_text} variables={detectVariables(prompt.prompt_text)} />
          <CopyButton text={prompt.prompt_text} />
        </div>
        {prompt.example_input && (
          <div className="text-sm">
            <p className="mb-1 font-medium">Example input</p>
            <p className="whitespace-pre-wrap text-muted-foreground">{prompt.example_input}</p>
          </div>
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
