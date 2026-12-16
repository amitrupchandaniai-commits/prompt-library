"use client"

import { useState, useTransition } from "react"
import { Play } from "lucide-react"
import { runPromptChain, type ChainRunResult } from "@/app/(app)/chains/actions"
import { CopyButton } from "@/components/prompts/CopyButton"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { chainProblem, chainVariables, type ChainStep } from "@/lib/chains/chain"
import { maxChainCostUsd } from "@/lib/chains/cost"
import { DEMO_CHAINS_LOCKED_MESSAGE } from "@/lib/demo"
import { DEFAULT_TEST_MODEL, TEST_MODELS } from "@/lib/validations/prompt-tests"

export function ChainRunner({ chainId, steps, readOnly }: { chainId: string; steps: ChainStep[]; readOnly: boolean }) {
  const [model, setModel] = useState<string>(DEFAULT_TEST_MODEL)
  const [inputValues, setInputValues] = useState<Record<string, string>>({})
  const [inputText, setInputText] = useState("")
  const [result, setResult] = useState<ChainRunResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isRunning, startRun] = useTransition()

  const canRun = chainProblem(steps) === null
  const variables = chainVariables(steps)
  const input = { inputValues, inputText }

  function run() {
    setError(null)
    setResult(null)
    startRun(async () => {
      try {
        const response = await runPromptChain(chainId, model, input)
        if (response.error !== undefined) setError(response.error)
        else setResult(response.result)
      } catch {
        setError("The chain didn't finish. Please try again. If it keeps happening, use shorter inputs or Haiku.")
      }
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Play className="size-4" />
          Run
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {readOnly ? DEMO_CHAINS_LOCKED_MESSAGE : "Runs every step in order. Answers aren't saved, so copy what you need."}
        </p>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            run()
          }}
        >
          {variables.map((name) => (
            <div key={name} className="space-y-2">
              <Label htmlFor={`run-${name}`}>{name}</Label>
              <Textarea
                id={`run-${name}`}
                rows={2}
                value={inputValues[name] ?? ""}
                onChange={(e) => setInputValues((prev) => ({ ...prev, [name]: e.target.value }))}
                required
              />
            </div>
          ))}
          <div className="space-y-2">
            <Label htmlFor="run-input">{variables.length > 0 ? "Extra input (optional)" : "Input"}</Label>
            <Textarea
              id="run-input"
              rows={3}
              value={inputText}
              placeholder="Added after the first prompt"
              onChange={(e) => setInputText(e.target.value)}
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Select
              value={model}
              onValueChange={(value) => value && setModel(value)}
              items={TEST_MODELS.map((m) => ({ value: m.model, label: m.label }))}
              disabled={readOnly || isRunning}
            >
              <SelectTrigger className="w-52" aria-label="Model for the run">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TEST_MODELS.map((m) => (
                  <SelectItem key={m.model} value={m.model}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button type="submit" disabled={readOnly || isRunning || !canRun}>
              {isRunning ? `Running ${steps.length} steps…` : "Run chain"}
            </Button>
            {canRun && (
              <span className="text-sm text-muted-foreground tabular-nums">
                Costs up to ${maxChainCostUsd(model, steps, input).toFixed(2)}
              </span>
            )}
          </div>
        </form>

        {error && (
          <p role="alert" className="mt-4 text-sm text-destructive">
            {error}
          </p>
        )}

        {result && (
          <div className="mt-5 space-y-4" aria-live="polite">
            {result.note && <p className="text-sm text-destructive">{result.note}</p>}
            {result.outputs.map((step, i) => {
              const answer = (
                <pre className="mt-2 max-h-96 overflow-auto rounded-md bg-muted/60 p-3 font-mono text-xs whitespace-pre-wrap">
                  {step.output}
                </pre>
              )
              return i === steps.length - 1 ? (
                <div key={i}>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-medium">Final answer: {step.title}</h3>
                    <CopyButton text={step.output} message="Answer copied to clipboard" />
                  </div>
                  {answer}
                </div>
              ) : (
                <details key={i} open={result.outputs.length < steps.length}>
                  <summary className="cursor-pointer text-sm text-muted-foreground">
                    Step {i + 1}: {step.title}
                  </summary>
                  {answer}
                </details>
              )
            })}
            <p className="text-xs text-muted-foreground tabular-nums">
              ${result.costUsd.toFixed(4)} · {(result.latencyMs / 1000).toFixed(1)}s
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
