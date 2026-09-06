import { requireSession } from "@/lib/dal"
import { listCategories } from "@/lib/queries/prompts"
import { listGalleryPrompts, getSavedGalleryPromptIds } from "@/lib/queries/gallery"
import { GalleryPromptCard } from "@/components/gallery/GalleryPromptCard"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

export default async function ExplorePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; category?: string }>
}) {
  const { q, category } = await searchParams
  const user = await requireSession()
  const categoryId = category && category !== "all" ? category : undefined

  const [categories, prompts, savedIds] = await Promise.all([
    listCategories(),
    listGalleryPrompts({ categoryId, q }),
    getSavedGalleryPromptIds(user.id),
  ])

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Explore</h1>
        <p className="mt-1 text-muted-foreground">
          A curated gallery of ready-made prompts. Save any of these into your own library.
        </p>
      </div>

      <form className="flex flex-wrap items-center gap-2" action="/explore">
        <Input name="q" placeholder="Search the gallery…" defaultValue={q} className="max-w-sm" />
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
        <Button type="submit" variant="secondary">
          Search
        </Button>
      </form>

      {prompts.length === 0 ? (
        <p className="text-sm text-muted-foreground">No gallery prompts match your filters yet.</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {prompts.map((prompt) => (
            <GalleryPromptCard key={prompt.id} prompt={prompt} alreadySaved={savedIds.has(prompt.id)} />
          ))}
        </div>
      )}
    </div>
  )
}
