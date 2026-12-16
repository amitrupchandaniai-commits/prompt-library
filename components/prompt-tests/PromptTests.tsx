"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"
import { FlaskConical, Pencil, Plus, RefreshCw, Trash2, TrendingDown } from "lucide-react"
import { deleteTestCase, runPromptTests } from "@/app/(app)/prompts/test-actions"
import { DEMO_TESTS_LOCKED_MESSAGE } from "@/lib/demo"
import { droppedScores, needsRerun, type TestRun } from "@/lib/prompt-tests/compare"
import { maxRunCostUsd } from "@/lib/prompt-tests/cost"
import { missingVariables } from "@/lib/prompt-tests/prompts"
import type { TestCase } from "@/lib/queries/prompt-tests"
import {
  DEFAULT_TEST_MODEL,
  findTestModel,
  MAX_TEST_CASES,
  TEST_MODELS,
} from "@/lib/validations/prompt-tests"
import { detectVariables } from "@/lib/variables"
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

export function PromptTests({
  promptId,
  promptText,
  currentVersion,
  cases,
  runs,
  readOnly,
}: {
  promptId: string
  promptText: string
  currentVersion: number | undefined
  cases: TestCase[]
  /** Newest first. */
  runs: TestRun[]
  readOnly: boolean
}) {
  const latestRun = runs.at(0)
  const [model, setModel] = useState<string>(
    findTestModel(latestRun?.model ?? "")?.model ?? DEFAULT_TEST_MODEL
  )
  const [editing, setEditing] = useState<TestCase | "new" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isRunning, startRun] = useTransition()
  const [isDeleting, startDelete] = useTransition()

  const variables = detectVariables(promptText)
  const rerun = needsRerun(runs, cases.length, currentVersion)
  const dropped =
    latestRun && latestRun.versionNumber === currentVersion ? droppedScores(runs, latestRun) : []

  function run() {
    setError(null)
    startRun(async () => {
      try {
        const result = await runPromptTests(promptId, model)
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
        const result = await deleteTestCase(promptId, testCase.id)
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
          {readOnly
            ? DEMO_TESTS_LOCKED_MESSAGE
            : "Check this prompt against sample inputs. An AI grader scores each answer from 0 to 10."}
        </p>
      </CardHeader>
      <CardContent className="space-y-5">
        {rerun && !readOnly && (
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
            const missing = missingVariables(promptText, testCase)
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
              A prompt can have up to {MAX_TEST_CASES} test cases.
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
          <Button onClick={run} disabled={readOnly || isRunning || cases.length === 0}>
            {isRunning ? "Running…" : "Run tests"}
          </Button>
          {cases.length > 0 && (
            <span className="text-sm text-muted-foreground tabular-nums">
              Costs up to ${maxRunCostUsd(model, promptText, cases).toFixed(2)}
            </span>
          )}
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        {runs.length > 0 && <TestRunHistory key={runs[0].id} runs={runs} />}
      </CardContent>
      {editing && (
        <TestCaseDialog
          key={editing === "new" ? "new" : editing.id}
          promptId={promptId}
          variables={variables}
          testCase={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </Card>
  )
}
