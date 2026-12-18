import Link from "next/link"
import { notFound } from "next/navigation"
import { isAdmin, requireSession } from "@/lib/dal"
import { getPromptById, listPromptVersions } from "@/lib/queries/prompts"
import { listCollections } from "@/lib/queries/collections"
import { detectVariables } from "@/lib/variables"
import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { UsePromptDialog } from "@/components/prompts/UsePromptDialog"
import { AddToCollectionMenu } from "@/components/prompts/AddToCollectionMenu"
import { RatingStars } from "@/components/prompts/RatingStars"
import { RateResult } from "@/components/prompts/RateResult"
import { needsImproving, NO_FEEDBACK } from "@/lib/feedback"
import { getPromptFeedback } from "@/lib/queries/feedback"
import { CopyButton } from "@/components/prompts/CopyButton"
import { FavoriteButton } from "@/components/prompts/FavoriteButton"
import { ArchiveDeleteMenu } from "@/components/prompts/ArchiveDeleteMenu"
import { VersionHistory } from "@/components/prompts/VersionHistory"
import { BestModelCard } from "@/components/prompt-tests/BestModelCard"
import { PromptTests } from "@/components/prompt-tests/PromptTests"
import { recommendModel } from "@/lib/prompt-tests/recommend"
import { listAnswerCosts, listTestCases, listTestRuns } from "@/lib/queries/prompt-tests"
import { cleanParts, FRAMEWORKS, isFrameworkId } from "@/lib/frameworks"
import { isDemoUser } from "@/lib/demo"
import { ExportMenu } from "@/components/export/ExportMenu"

// Running a prompt's tests is a Server Action on this page, and up to 10 cases
// at two AI calls each can take a few minutes.
export const maxDuration = 300

export default async function PromptDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const user = await requireSession()

  const [prompt, collections, versions, testCases, testRuns, answerCosts, allFeedback] = await Promise.all([
    getPromptById(user.id, id),
    listCollections(user.id),
    listPromptVersions(id),
    listTestCases(user.id, id),
    listTestRuns(user.id, id),
    listAnswerCosts(user.id, id),
    getPromptFeedback(),
  ])

  if (!prompt) notFound()

  const feedback = allFeedback.get(prompt.id) ?? NO_FEEDBACK
  const isFlagged = needsImproving(feedback)
  const variables = detectVariables(prompt.prompt_text)
  const tags =
    prompt.prompt_tags
      ?.map((pt: { tags: { name: string } | null }) => pt.tags?.name)
      .filter((name): name is string => Boolean(name)) ?? []
  const framework = isFrameworkId(prompt.framework) ? FRAMEWORKS[prompt.framework] : null
  const frameworkParts = framework ? cleanParts(framework.id, prompt.framework_parts) : {}
  const recommendation = recommendModel(testRuns, answerCosts)
  const isFavorite = (prompt.favorites?.length ?? 0) > 0

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{prompt.title}</h1>
          {prompt.description && (
            <p className="mt-1 text-muted-foreground">{prompt.description}</p>
          )}
        </div>
        <FavoriteButton promptId={prompt.id} isFavorite={isFavorite} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {prompt.categories?.name && <Badge variant="secondary">{prompt.categories.name}</Badge>}
        {prompt.difficulty && <Badge variant="outline">{prompt.difficulty}</Badge>}
        {framework && <Badge variant="outline">{framework.name}</Badge>}
        {tags.map((tag: string) => (
          <Badge key={tag} variant="outline">
            {tag}
          </Badge>
        ))}
        {isFlagged && <Badge variant="destructive">Needs improving</Badge>}
        {prompt.is_archived && <Badge variant="destructive">Archived</Badge>}
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">Prompt</CardTitle>
          <CopyButton text={prompt.prompt_text} libraryId={`prompt:${prompt.id}`} />
        </CardHeader>
        <CardContent>
          <pre className="max-h-[32rem] overflow-auto rounded-md bg-muted/60 p-4 font-mono text-sm whitespace-pre-wrap">
            {prompt.prompt_text}
          </pre>
        </CardContent>
      </Card>

      <div className="flex flex-wrap gap-2">
        <UsePromptDialog promptText={prompt.prompt_text} variables={variables} libraryId={`prompt:${prompt.id}`} />
        <Link
          href={`/prompts/${prompt.id}/edit`}
          className={buttonVariants({ variant: "outline" })}
        >
          Edit
        </Link>
        <AddToCollectionMenu
          promptId={prompt.id}
          collections={collections.map((c) => ({
            id: c.id,
            name: c.name,
            promptIds:
              c.collection_prompts?.map((cp: { prompt_id: string }) => cp.prompt_id) ?? [],
          }))}
        />
        <Link
          href={`/prompt-improver?promptId=${prompt.id}`}
          className={buttonVariants({ variant: isFlagged ? "default" : "outline" })}
        >
          Improve with AI
        </Link>
        <Button variant="outline" disabled title="Ships in a later phase">
          Create variation
        </Button>
        <Link
          href={`/prompt-tester?promptId=${prompt.id}`}
          className={buttonVariants({ variant: "outline" })}
        >
          Test prompt
        </Link>
        <ExportMenu scope="prompt" id={prompt.id} canSaveToDrive={await isAdmin()} />
        <ArchiveDeleteMenu promptId={prompt.id} isArchived={prompt.is_archived} />
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        {!isDemoUser(user) && <RateResult libraryId={`prompt:${prompt.id}`} totals={feedback} />}
        <span className="text-muted-foreground">
          {feedback.uses === 0 ? "Not used yet" : `Used ${feedback.uses === 1 ? "once" : `${feedback.uses} times`}`}
        </span>
      </div>

      <Separator />

      {recommendation && (
        <BestModelCard recommendation={recommendation} currentVersion={versions[0]?.version_number} />
      )}

      <PromptTests
        promptId={prompt.id}
        // Tests run against the saved version, so estimate from its text too.
        promptText={versions[0]?.prompt_text ?? prompt.prompt_text}
        currentVersion={versions[0]?.version_number}
        cases={testCases}
        runs={testRuns}
        readOnly={isDemoUser(user)}
      />

      <div className="grid gap-6 sm:grid-cols-2">
        {framework && Object.keys(frameworkParts).length > 0 && (
          <Card className="sm:col-span-2">
            <CardHeader>
              <CardTitle className="text-base">{framework.name} parts</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="space-y-3 text-sm">
                {framework.parts
                  .filter((part) => frameworkParts[part.key])
                  .map((part) => (
                    <div key={part.key}>
                      <dt className="font-medium">{part.label}</dt>
                      <dd className="whitespace-pre-wrap text-muted-foreground">
                        {frameworkParts[part.key]}
                      </dd>
                    </div>
                  ))}
              </dl>
            </CardContent>
          </Card>
        )}

        {variables.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Variables</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-1.5">
              {variables.map((v) => (
                <Badge key={v} variant="outline">
                  {`{{${v}}}`}
                </Badge>
              ))}
            </CardContent>
          </Card>
        )}

        {(prompt.example_input || prompt.example_output) && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Example</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {prompt.example_input && (
                <div>
                  <div className="mb-1 font-medium">Input</div>
                  <p className="whitespace-pre-wrap text-muted-foreground">
                    {prompt.example_input}
                  </p>
                </div>
              )}
              {prompt.example_output && (
                <div>
                  <div className="mb-1 font-medium">Output</div>
                  <p className="whitespace-pre-wrap text-muted-foreground">
                    {prompt.example_output}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {prompt.instructions && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Instructions</CardTitle>
            </CardHeader>
            <CardContent className="text-sm whitespace-pre-wrap text-muted-foreground">
              {prompt.instructions}
            </CardContent>
          </Card>
        )}

        {prompt.notes && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Notes</CardTitle>
            </CardHeader>
            <CardContent className="text-sm whitespace-pre-wrap text-muted-foreground">
              {prompt.notes}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Your rating</CardTitle>
          </CardHeader>
          <CardContent>
            <RatingStars promptId={prompt.id} rating={prompt.user_rating} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recommended models</CardTitle>
          </CardHeader>
          <CardContent>
            {prompt.recommended_models.length === 0 ? (
              <p className="text-sm text-muted-foreground">Not specified.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {prompt.recommended_models.map((m: string) => (
                  <Badge key={m} variant="secondary">
                    {m}
                  </Badge>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Version history</CardTitle>
        </CardHeader>
        <CardContent>
          <VersionHistory promptId={prompt.id} versions={versions} />
        </CardContent>
      </Card>
    </div>
  )
}
