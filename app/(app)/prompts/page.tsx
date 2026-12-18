import Link from "next/link"
import { isAdmin, requireSession } from "@/lib/dal"
import { listPrompts, listCategories, searchPromptsSemantic } from "@/lib/queries/prompts"
import { FRAMEWORK_LIST, isFrameworkId } from "@/lib/frameworks"
import { needsImproving } from "@/lib/feedback"
import { getPromptFeedback } from "@/lib/queries/feedback"
import { PromptCard } from "@/components/prompts/PromptCard"
import { ExportMenu } from "@/components/export/ExportMenu"
import { Button, buttonVariants } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

export default async function PromptsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; category?: string; framework?: string; sort?: string; show?: string }>
}) {
  const { q, category, framework: frameworkParam, sort, show } = await searchParams
  const user = await requireSession()
  const categoryId = category && category !== "all" ? category : undefined
  const framework = isFrameworkId(frameworkParam) ? frameworkParam : undefined
  const trimmedQuery = q?.trim()

  const [categories, feedback] = await Promise.all([listCategories(), getPromptFeedback()])
  const onlyFlagged = show === "needs-improving"

  let prompts: Awaited<ReturnType<typeof listPrompts>>["prompts"] = []
  let usedSemanticSearch = false

  if (trimmedQuery) {
    try {
      const result = await searchPromptsSemantic({ userId: user.id, query: trimmedQuery, categoryId, framework })
      prompts = result.prompts
      usedSemanticSearch = true
    } catch {
      // No OPENAI_API_KEY, or the embedding call failed — degrade to keyword search
      // rather than break the page.
      const result = await listPrompts({ userId: user.id, search: trimmedQuery, categoryId, framework })
      prompts = result.prompts
    }
  } else {
    const result = await listPrompts({ userId: user.id, categoryId, framework })
    prompts = result.prompts
  }

  const flagged = prompts.filter((p) => needsImproving(feedback.get(p.id)))
  const sorted = onlyFlagged ? flagged : [...prompts]
  if (sort === "top-rated") {
    sorted.sort((a, b) => (b.user_rating ?? 0) - (a.user_rating ?? 0))
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Prompt Library</h1>
        <div className="flex items-center gap-2">
          <Link href="/prompts/import" className={buttonVariants({ variant: "outline" })}>
            Import
          </Link>
          <ExportMenu scope="library" canSaveToDrive={await isAdmin()} />
          <Link href="/prompts/new" className={buttonVariants()}>
            New prompt
          </Link>
        </div>
      </div>

      <form className="flex flex-wrap items-center gap-2" action="/prompts">
        <Input
          name="q"
          placeholder="Search your prompt intelligence… (try a full sentence)"
          defaultValue={q}
          className="max-w-sm"
        />
        <Select
          name="category"
          items={[{ value: "all", label: "All categories" }, ...categories.map((c) => ({ value: c.id, label: c.name }))]}
          defaultValue={category ?? "all"}
        >
          <SelectTrigger className="w-56">
            <SelectValue placeholder="All categories" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            {categories.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          name="framework"
          items={[
            { value: "all", label: "All frameworks" },
            ...FRAMEWORK_LIST.map((f) => ({ value: f.id, label: f.name })),
          ]}
          defaultValue={framework ?? "all"}
        >
          <SelectTrigger className="w-44" aria-label="Framework">
            <SelectValue placeholder="All frameworks" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All frameworks</SelectItem>
            {FRAMEWORK_LIST.map((f) => (
              <SelectItem key={f.id} value={f.id}>
                {f.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button type="submit" variant="secondary">
          Search
        </Button>
        {usedSemanticSearch && <Badge variant="outline">Semantic search</Badge>}
      </form>

      {onlyFlagged ? (
        <p className="text-sm">
          Showing prompts that need improving.{" "}
          <Link href="/prompts" className="underline underline-offset-4">
            Show all
          </Link>
        </p>
      ) : (
        flagged.length > 0 && (
          <p className="text-sm">
            <Link href="/prompts?show=needs-improving" className="underline underline-offset-4">
              {flagged.length === 1 ? "1 prompt needs improving" : `${flagged.length} prompts need improving`}
            </Link>
          </p>
        )
      )}

      {sorted.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No prompts match your filters yet.{" "}
          <Link href="/prompts/new" className="underline underline-offset-4">
            Create one
          </Link>
          .
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {sorted.map((prompt) => (
            <PromptCard key={prompt.id} prompt={prompt} isFlagged={needsImproving(feedback.get(prompt.id))} />
          ))}
        </div>
      )}
    </div>
  )
}
