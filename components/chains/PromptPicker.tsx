"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { ChainPrompt } from "@/lib/queries/chains"

const MAX_MATCHES = 8

export function PromptPicker({
  id,
  label,
  prompts,
  selected,
  onSelect,
}: {
  id: string
  label: string
  prompts: ChainPrompt[]
  selected: ChainPrompt | undefined
  onSelect: (prompt: ChainPrompt | undefined) => void
}) {
  const [search, setSearch] = useState("")

  if (selected) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-md border p-2.5 text-sm">
        <div className="min-w-0">
          <p className="truncate font-medium">{selected.title}</p>
          <p className="truncate text-xs text-muted-foreground">
            {selected.variables.length > 0 ? selected.variables.join(", ") : "No variables"}
          </p>
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={() => onSelect(undefined)}>
          Change
        </Button>
      </div>
    )
  }

  const term = search.trim().toLowerCase()
  const matches = prompts.filter((p) => p.title.toLowerCase().includes(term))
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={search}
        placeholder="Search your prompts"
        autoComplete="off"
        onChange={(e) => setSearch(e.target.value)}
        // Enter would submit the whole chain.
        onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
      />
      <ul className="divide-y rounded-md border text-sm">
        {matches.slice(0, MAX_MATCHES).map((prompt) => (
          <li key={prompt.id}>
            <button
              type="button"
              className="w-full truncate px-2.5 py-1.5 text-left hover:bg-accent/50"
              onClick={() => onSelect(prompt)}
            >
              {prompt.title}
            </button>
          </li>
        ))}
        {matches.length === 0 && <li className="px-2.5 py-1.5 text-muted-foreground">No prompts match.</li>}
      </ul>
      {matches.length > MAX_MATCHES && (
        <p className="text-xs text-muted-foreground">{matches.length - MAX_MATCHES} more. Type to narrow the list.</p>
      )}
    </div>
  )
}
