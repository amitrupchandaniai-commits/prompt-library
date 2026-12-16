import { CopyButton } from "@/components/prompts/CopyButton"
import { DeleteTechniqueButton } from "@/components/scout/DeleteTechniqueButton"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { requireAdmin } from "@/lib/dal"
import { createClient } from "@/lib/supabase/server"

export default async function TechniquesPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireAdmin()
  const q = (await searchParams).q?.trim() ?? ""
  const supabase = await createClient()

  let query = supabase
    .from("scout_techniques")
    .select("id, name, description, example, times_seen, source_name, source_url, created_at")
    .order("last_seen_at", { ascending: false })
    .limit(200)
  // Only letters, digits, spaces and hyphens: anything else could change the filter.
  const term = q.replace(/[^\p{L}\p{N} -]/gu, " ").trim()
  if (term) query = query.or(`name.ilike.%${term}%,description.ilike.%${term}%`)
  const { data: techniques, error } = await query
  if (error) throw error

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Techniques</h1>
        <p className="mt-1 text-muted-foreground">
          Prompting techniques Prompt Scout found in your sources, newest first.
        </p>
      </div>

      <form className="flex gap-2" action="/prompt-scout/techniques">
        <Input name="q" aria-label="Search techniques" placeholder="Search techniques" defaultValue={q} className="max-w-sm" />
        <Button type="submit" variant="secondary">
          Search
        </Button>
      </form>

      {techniques.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {term ? "No techniques match your search." : "None yet. They're added the next time Prompt Scout runs."}
        </p>
      )}

      {techniques.map((technique) => (
        <Card key={technique.id}>
          <CardHeader className="flex flex-row items-start justify-between gap-2">
            <div className="space-y-1">
              <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                {technique.name}
                {technique.times_seen > 1 && <Badge variant="secondary">Seen {technique.times_seen} times</Badge>}
              </CardTitle>
              <p className="text-sm text-muted-foreground">{technique.description}</p>
            </div>
            <DeleteTechniqueButton id={technique.id} name={technique.name} />
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <pre className="max-h-72 overflow-auto rounded-md bg-muted/60 p-3 font-mono text-sm whitespace-pre-wrap">
              {technique.example}
            </pre>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CopyButton text={technique.example} message="Example copied to clipboard" />
              <a
                href={/^https?:\/\//i.test(technique.source_url) ? technique.source_url : undefined}
                target="_blank"
                rel="noreferrer"
                className="text-muted-foreground underline underline-offset-4"
              >
                {technique.source_name ?? "Source"}
              </a>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
