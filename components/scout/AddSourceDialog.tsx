"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"
import { addSources, findSources, type FindResult } from "@/app/(app)/sources/actions"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"

export function AddSourceDialog() {
  const [open, setOpen] = useState(false)
  const [addresses, setAddresses] = useState("")
  const [results, setResults] = useState<FindResult[] | null>(null)
  const [names, setNames] = useState<Record<string, string>>({})
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set())
  const [trustScore, setTrustScore] = useState("70")
  const [error, setError] = useState<string>()
  const [isPending, startTransition] = useTransition()

  const found = (results ?? []).flatMap((result) => (result.source ? [result.source] : []))
  const chosen = found.filter((source) => !skipped.has(source.url))

  function reset() {
    setResults(null)
    setNames({})
    setSkipped(new Set())
    setError(undefined)
  }

  function find() {
    startTransition(async () => {
      reset()
      const response = await findSources(addresses).catch(() => ({ error: "Couldn't check these. Please try again." }))
      if ("error" in response) setError(response.error)
      else setResults(response.results)
    })
  }

  function add() {
    startTransition(async () => {
      const response = await addSources(
        chosen.map((source) => ({ name: names[source.url] ?? source.name, url: source.url, type: source.type })),
        Number(trustScore)
      ).catch(() => ({ error: "Couldn't add these sources. Please try again." }))
      if ("error" in response) {
        setError(response.error)
        return
      }
      toast.success(response.added === 1 ? "Source added" : `${response.added} sources added`)
      setOpen(false)
      setAddresses("")
      reset()
    })
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button />}>Add sources</DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Add sources</DialogTitle>
          <DialogDescription>
            Paste the address of a blog, newsletter or docs page. Prompt Scout finds its feed, or reads the page if it has
            none.
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            find()
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="addresses">Addresses, one per line (up to 10)</Label>
            <Textarea
              id="addresses"
              rows={3}
              required
              placeholder={"example.com/blog\nhttps://example.org/feed.xml"}
              value={addresses}
              onChange={(e) => setAddresses(e.target.value)}
            />
          </div>
          <Button type="submit" variant={found.length > 0 ? "outline" : "default"} disabled={isPending}>
            {isPending && !results ? "Checking…" : "Find sources"}
          </Button>
        </form>

        {results && (
          <ul className="space-y-2">
            {results.map(({ input, source, error: problem }) => (
              <li key={input} className="space-y-2 rounded-md border p-3 text-sm">
                {source ? (
                  <>
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        className="accent-primary"
                        aria-label={`Add ${source.name}`}
                        checked={!skipped.has(source.url)}
                        onChange={(e) => {
                          const next = new Set(skipped)
                          if (e.target.checked) next.delete(source.url)
                          else next.add(source.url)
                          setSkipped(next)
                        }}
                      />
                      <Input
                        aria-label="Name"
                        maxLength={200}
                        value={names[source.url] ?? source.name}
                        onChange={(e) => setNames({ ...names, [source.url]: e.target.value })}
                      />
                      <Badge variant="outline">{source.type === "rss" ? "Feed" : "Page"}</Badge>
                    </div>
                    <p className="break-all text-muted-foreground">{source.url}</p>
                    {source.latest.length > 0 && (
                      <p className="line-clamp-2 text-muted-foreground">Latest: {source.latest.join("; ")}</p>
                    )}
                  </>
                ) : (
                  <>
                    <p className="font-medium break-all">{input}</p>
                    <p className="text-destructive">{problem}</p>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        {found.length > 0 && (
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="space-y-2">
              <Label htmlFor="trustScore">Trust score (0-100)</Label>
              <Input
                id="trustScore"
                type="number"
                min={0}
                max={100}
                className="w-24"
                value={trustScore}
                onChange={(e) => setTrustScore(e.target.value)}
              />
            </div>
            <Button onClick={add} disabled={isPending || chosen.length === 0}>
              {chosen.length === 1 ? "Add 1 source" : `Add ${chosen.length} sources`}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
