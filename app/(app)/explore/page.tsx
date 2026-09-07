import Link from "next/link"
import { requireSession } from "@/lib/dal"
import { listCategories } from "@/lib/queries/prompts"
import {
  listGalleryPrompts,
  getSavedGalleryPromptIds,
  GALLERY_PAGE_SIZE,
} from "@/lib/queries/gallery"
import { GalleryPromptCard } from "@/components/gallery/GalleryPromptCard"
import { Button, buttonVariants } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { cn } from "@/lib/utils"

export default async function ExplorePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; category?: string; page?: string }>
}) {
  const { q, category, page: pageParam } = await searchParams
  const user = await requireSession()
  const categoryId = category && category !== "all" ? category : undefined
  const page = Math.max(1, Number(pageParam) || 1)

  const [categories, { prompts, count }, savedIds] = await Promise.all([
    listCategories(),
    listGalleryPrompts({ categoryId, q, page }),
    getSavedGalleryPromptIds(user.id),
  ])

  const totalPages = Math.max(1, Math.ceil(count / GALLERY_PAGE_SIZE))
  const pageHref = (p: number) => {
    const params = new URLSearchParams()
    if (q) params.set("q", q)
    if (category) params.set("category", category)
    if (p > 1) params.set("page", String(p))
    const qs = params.toString()
    return qs ? `/explore?${qs}` : "/explore"
  }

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
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {prompts.map((prompt) => (
              <GalleryPromptCard key={prompt.id} prompt={prompt} alreadySaved={savedIds.has(prompt.id)} />
            ))}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-2">
              <p className="text-sm text-muted-foreground">
                Page {page} of {totalPages} — {count} prompt{count === 1 ? "" : "s"}
              </p>
              <div className="flex gap-2">
                <Link
                  href={pageHref(page - 1)}
                  aria-disabled={page <= 1}
                  className={cn(
                    buttonVariants({ variant: "outline", size: "sm" }),
                    page <= 1 && "pointer-events-none opacity-50"
                  )}
                >
                  Previous
                </Link>
                <Link
                  href={pageHref(page + 1)}
                  aria-disabled={page >= totalPages}
                  className={cn(
                    buttonVariants({ variant: "outline", size: "sm" }),
                    page >= totalPages && "pointer-events-none opacity-50"
                  )}
                >
                  Next
                </Link>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
