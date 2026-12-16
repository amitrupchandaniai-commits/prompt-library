"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"
import { FlaskConical, Pencil, Plus, RefreshCw, Trash2, TrendingDown } from "lucide-react"
import { droppedScores, needsRerun, type TestRun } from "@/lib/prompt-tests/compare"
import type { TestCase } from "@/lib/queries/prompt-tests"
import {
  DEFAULT_TEST_MODEL,
  findTestModel,
  MAX_TEST_CASES,
  TEST_MODELS,
} from "@/lib/validations/prompt-tests"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { TestCaseDialog } from "./TestCaseDialog"
import { modelName, TestRunHistory } from "./TestRunHistory"

type Result = Promise<{ error?: string }>

export type TestActions = {
  run: (model: string) => Result
  saveCase: (caseId: string | null, input: unknown) => Result
  deleteCase: (caseId: string) => Result
  /** Answers for one run, by result id. */
  loadOutputs: (runId: string) => Promise<Record<string, string>>
}

/** Test cases, a run button and the score history, for a prompt or a chain. */
export function TestPanel({
  noun,
  intro,
  canRun = true,
  variables,
  currentVersion,
  cases,
  runs,
  readOnly,
  missing: missingFor,
  maxCostUsd,
  actions,
}: {
  noun: "prompt" | "chain"
  intro: string
  /** False while something else has to be fixed first. Cases and history still show. */
  canRun?: boolean
  variables: string[]
  currentVersion: number | undefined
  cases: TestCase[]
  /** Newest first. */
  runs: TestRun[]
  readOnly: boolean
  /** Variables a test case has no value for. */
  missing: (testCase: TestCase) => string[]
  maxCostUsd: (model: string) => number
  actions: TestActions
}) {
  const latestRun = runs.at(0)
  const [model, setModel] = useState<string>(
    findTestModel(latestRun?.model ?? "")?.model ?? DEFAULT_TEST_MODEL
  )
  const [editing, setEditing] = useState<TestCase | "new" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isRunning, startRun] = useTransition()
  const [isDeleting, startDelete] = useTransition()

  const locked = readOnly || !canRun
  const rerun = needsRerun(runs, cases.length, currentVersion)
  const dropped =
    latestRun && latestRun.versionNumber === currentVersion ? droppedScores(runs, latestRun) : []

  function run() {
    setError(null)
    startRun(async () => {
      try {
        const result = await actions.run(model)
        if (result.error) setError(result.error)
        else toast.success("Tests finished")
      } catch {
        // E.g. the request timed out. Results are saved one by one, so some may be there.
        setError("The run didn't finish. Reload the page to see any results that were saved.")
      }
    })
  }

  function remove(testCase: TestCase) {
    if (!confirm(`Delete "${testCase.name}"? Its past scores stay in the history.`)) return
    startDelete(async () => {
      try {
        const result = await actions.deleteCase(testCase.id)
        if (result.error) toast.error(result.error)
      } catch {
        toast.error("Couldn't delete the test case. Please try again.")
      }
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <FlaskConical className="size-4" />
          Tests
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {intro}
        </p>
      </CardHeader>
      <CardContent className="space-y-5">
        {rerun && !locked && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border bg-muted/50 p-3 text-sm">
            <p>
              Version {currentVersion} hasn&apos;t been tested yet. Rerun the tests to see if any
              score dropped.
            </p>
            <Button size="sm" onClick={run} disabled={isRunning}>
              <RefreshCw className="size-4" />
              {isRunning ? "Running…" : `Rerun on ${modelName(model)}`}
            </Button>
          </div>
        )}

        {dropped.length > 0 && latestRun && (
          <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm">
            <p className="flex items-center gap-2 font-medium text-destructive">
              <TrendingDown className="size-4" />
              {dropped.length === 1 ? "1 score" : `${dropped.length} scores`} dropped on{" "}
              {modelName(latestRun.model)}
            </p>
            <ul className="mt-1 space-y-0.5">
              {dropped.map((d) => (
                <li key={d.resultId}>
                  {d.caseName}: {d.before} in v{d.beforeVersion}, now {d.after}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="space-y-2">
          {cases.length === 0 && <p className="text-sm text-muted-foreground">No test cases yet.</p>}
          {cases.map((testCase) => {
            const missing = missingFor(testCase)
            return (
              <div
                key={testCase.id}
                className="flex items-center justify-between gap-2 rounded-md border p-2.5 text-sm"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium">{testCase.name}</p>
                  {missing.length > 0 ? (
                    <p className="text-xs text-destructive">Needs a value for {missing.join(", ")}</p>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      {testCase.expectedPoints.length} expected · {testCase.bannedContent.length} banned
                      · {testCase.formatRules.length} format
                    </p>
                  )}
                </div>
                {!readOnly && (
                  <div className="flex shrink-0 gap-1">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Edit ${testCase.name}`}
                      onClick={() => setEditing(testCase)}
                    >
                      <Pencil className="size-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Delete ${testCase.name}`}
                      disabled={isDeleting}
                      onClick={() => remove(testCase)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                )}
              </div>
            )
          })}
          <Button
            variant="outline"
            size="sm"
            disabled={readOnly || cases.length >= MAX_TEST_CASES}
            onClick={() => setEditing("new")}
          >
            <Plus className="size-4" />
            Add test case
          </Button>
          {cases.length >= MAX_TEST_CASES && (
            <p className="text-xs text-muted-foreground">
              A {noun} can have up to {MAX_TEST_CASES} test cases.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Select
            value={model}
            onValueChange={(value) => value && setModel(value)}
            items={TEST_MODELS.map((m) => ({ value: m.model, label: m.label }))}
            disabled={readOnly || isRunning}
          >
            <SelectTrigger className="w-52" aria-label="Model to test">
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
          <Button onClick={run} disabled={locked || isRunning || cases.length === 0}>
            {isRunning ? "Running…" : "Run tests"}
          </Button>
          {cases.length > 0 && canRun && (
            <span className="text-sm text-muted-foreground tabular-nums">
              Costs up to ${maxCostUsd(model).toFixed(2)}
            </span>
          )}
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        {runs.length > 0 && <TestRunHistory key={runs[0].id} runs={runs} loadOutputs={actions.loadOutputs} />}
      </CardContent>
      {editing && (
        <TestCaseDialog
          key={editing === "new" ? "new" : editing.id}
          save={actions.saveCase}
          variables={variables}
          testCase={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </Card>
  )
}
