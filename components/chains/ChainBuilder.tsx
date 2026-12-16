"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react"
import { saveChain } from "@/app/(app)/chains/actions"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import type { ChainPrompt } from "@/lib/queries/chains"
import { MAX_CHAIN_STEPS, MIN_CHAIN_STEPS } from "@/lib/validations/chains"
import { PromptPicker } from "./PromptPicker"

type DraftStep = { key: number; promptId: string | null; inputVariable: string | null }

export type ChainDraft = {
  id: string
  name: string
  description: string | null
  steps: Omit<DraftStep, "key">[]
}

const EMPTY_STEP = { promptId: null, inputVariable: null }
/** Lowercase, so it can't be mistaken for a variable name. */
const AFTER_PROMPT = "after"

/** With one variable there's only one sensible place for the previous answer. */
const defaultVariable = (prompt: ChainPrompt | undefined) =>
  prompt?.variables.length === 1 ? prompt.variables[0] : null

export function ChainBuilder({ prompts, chain }: { prompts: ChainPrompt[]; chain?: ChainDraft }) {
  const router = useRouter()
  const [name, setName] = useState(chain?.name ?? "")
  const [description, setDescription] = useState(chain?.description ?? "")
  const [steps, setSteps] = useState<DraftStep[]>(() =>
    (chain?.steps ?? Array(MIN_CHAIN_STEPS).fill(EMPTY_STEP)).map((step, key) => ({ ...step, key }))
  )
  const [nextKey, setNextKey] = useState(MAX_CHAIN_STEPS)
  const [error, setError] = useState<string | null>(null)
  const [isSaving, startSave] = useTransition()

  const findPrompt = (id: string | null) => prompts.find((p) => p.id === id)

  /** Nothing comes before the first step, and a step that stops being first needs its link back. */
  function reorder(change: (steps: DraftStep[]) => DraftStep[]) {
    setSteps((prev) =>
      change(prev).map((step, i) => {
        if (i === 0) return { ...step, inputVariable: null }
        if (step.key !== prev[0].key) return step
        return { ...step, inputVariable: defaultVariable(findPrompt(step.promptId)) }
      })
    )
  }

  function move(index: number, by: 1 | -1) {
    reorder((prev) => {
      const next = [...prev]
      ;[next[index], next[index + by]] = [next[index + by], next[index]]
      return next
    })
  }

  const update = (key: number, change: Partial<DraftStep>) =>
    setSteps((prev) => prev.map((step) => (step.key === key ? { ...step, ...change } : step)))

  function save() {
    setError(null)
    if (steps.some((step) => !step.promptId)) {
      setError("Choose a prompt for every step.")
      return
    }
    startSave(async () => {
      try {
        const result = await saveChain(chain?.id ?? null, {
          name,
          description,
          steps: steps.map(({ promptId, inputVariable }) => ({ promptId, inputVariable })),
        })
        if (result.error || !result.id) {
          setError(result.error ?? "Couldn't save the chain. Please try again.")
          return
        }
        toast.success("Chain saved")
        router.push(`/chains/${result.id}`)
      } catch {
        setError("Couldn't save the chain. Please try again.")
      }
    })
  }

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <div className="space-y-2">
        <Label htmlFor="chain-name">Name</Label>
        <Input
          id="chain-name"
          value={name}
          maxLength={120}
          placeholder="e.g. Notes to client email"
          onChange={(e) => setName(e.target.value)}
          required
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="chain-description">Description (optional)</Label>
        <Textarea
          id="chain-description"
          rows={2}
          maxLength={500}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>

      <ol className="space-y-3">
        {steps.map((step, i) => {
          const prompt = findPrompt(step.promptId)
          const links = [
            ...(prompt?.variables ?? []).map((v) => ({ value: v, label: `Replaces {{${v}}}` })),
            { value: AFTER_PROMPT, label: "Added after the prompt" },
          ]
          return (
            <li key={step.key}>
              <Card>
                <CardContent className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium">Step {i + 1}</span>
                    <div className="flex gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Move step ${i + 1} up`}
                        disabled={i === 0}
                        onClick={() => move(i, -1)}
                      >
                        <ArrowUp className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Move step ${i + 1} down`}
                        disabled={i === steps.length - 1}
                        onClick={() => move(i, 1)}
                      >
                        <ArrowDown className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove step ${i + 1}`}
                        disabled={steps.length <= MIN_CHAIN_STEPS}
                        onClick={() => reorder((prev) => prev.filter((s) => s.key !== step.key))}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>

                  <PromptPicker
                    id={`step-${step.key}`}
                    label={`Prompt for step ${i + 1}`}
                    prompts={prompts}
                    selected={prompt}
                    onSelect={(next) =>
                      update(step.key, { promptId: next?.id ?? null, inputVariable: i > 0 ? defaultVariable(next) : null })
                    }
                  />

                  {prompt && i > 0 && (
                    <div className="space-y-2">
                      <Label htmlFor={`link-${step.key}`}>Answer from step {i}</Label>
                      <Select
                        value={step.inputVariable ?? AFTER_PROMPT}
                        onValueChange={(value) =>
                          value && update(step.key, { inputVariable: value === AFTER_PROMPT ? null : value })
                        }
                        items={links}
                      >
                        <SelectTrigger id={`link-${step.key}`} className="w-full sm:w-72">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {links.map((link) => (
                            <SelectItem key={link.value} value={link.value}>
                              {link.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </CardContent>
              </Card>
            </li>
          )
        })}
      </ol>

      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={steps.length >= MAX_CHAIN_STEPS}
        onClick={() => {
          setSteps((prev) => [...prev, { ...EMPTY_STEP, key: nextKey }])
          setNextKey((key) => key + 1)
        }}
      >
        <Plus className="size-4" />
        Add step
      </Button>
      {steps.length >= MAX_CHAIN_STEPS && (
        <p className="text-xs text-muted-foreground">A chain can have up to {MAX_CHAIN_STEPS} steps.</p>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => router.push(chain ? `/chains/${chain.id}` : "/chains")}>
          Cancel
        </Button>
        <Button type="submit" disabled={isSaving}>
          {isSaving ? "Saving…" : "Save chain"}
        </Button>
      </div>
    </form>
  )
}
