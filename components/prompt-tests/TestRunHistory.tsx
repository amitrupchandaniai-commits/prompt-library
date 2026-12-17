"use client"

import { useState } from "react"
import { toast } from "sonner"
import { ChevronDown, ChevronRight, TrendingDown } from "lucide-react"
import { averageScore, scoreChanges, scoreMatrix, type TestRun } from "@/lib/prompt-tests/compare"
import { findTestModel } from "@/lib/validations/prompt-tests"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"

export const modelName = (model: string) => findTestModel(model)?.label ?? model

// Fixed locale and timezone so server and browser render the same text (see VersionHistory).
const formatDate = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })

type LoadOutputs = (runId: string) => Promise<Record<string, string>>

export function TestRunHistory({ runs, loadOutputs }: { runs: TestRun[]; loadOutputs: LoadOutputs }) {
  const [openRunId, setOpenRunId] = useState<string | null>(runs[0]?.id ?? null)
  const { models, rows } = scoreMatrix(runs)

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <h3 className="text-sm font-medium">Latest average by version and model</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th scope="col" className="py-1.5 pr-4 font-medium">
                  Version
                </th>
                {models.map((model) => (
                  <th key={model} scope="col" className="py-1.5 pr-4 font-medium">
                    {modelName(model)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.version} className="border-t">
                  <th scope="row" className="py-1.5 pr-4 text-left font-medium">
                    v{row.version}
                  </th>
                  {row.cells.map((cell, i) => (
                    <td key={models[i]} className="py-1.5 pr-4 tabular-nums">
                      {cell ? (
                        <>
                          {cell.average.toFixed(1)}
                          <span className="text-xs text-muted-foreground">
                            {" "}
                            ({cell.scored} case{cell.scored === 1 ? "" : "s"})
                          </span>
                        </>
                      ) : (
                        <span className="text-muted-foreground">No score</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-medium">Runs</h3>
        {runs.map((run) => (
          <RunRow
            key={run.id}
            run={run}
            runs={runs}
            loadOutputs={loadOutputs}
            open={openRunId === run.id}
            onToggle={() => setOpenRunId((id) => (id === run.id ? null : run.id))}
          />
        ))}
      </div>
    </div>
  )
}

function RunRow({
  run,
  runs,
  loadOutputs,
  open,
  onToggle,
}: {
  run: TestRun
  runs: TestRun[]
  loadOutputs: LoadOutputs
  open: boolean
  onToggle: () => void
}) {
  const [outputs, setOutputs] = useState<Record<string, string> | null>(null)
  const [loading, setLoading] = useState(false)
  const average = averageScore(run)
  const changes = scoreChanges(runs, run)
  const droppedCount = changes.filter((c) => c.after < c.before).length
  const cost = run.results.reduce((sum, r) => sum + r.costUsd, 0)

  async function showAnswers() {
    setLoading(true)
    try {
      setOutputs(await loadOutputs(run.id))
    } catch {
      toast.error("Couldn't load the answers. Please try again.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="rounded-md border text-sm">
      <button
        type="button"
        className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-md p-2.5 text-left hover:bg-accent/50"
        aria-expanded={open}
        onClick={onToggle}
      >
        {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
        <span className="font-medium tabular-nums">
          {average === null ? "Not scored" : `${average.toFixed(1)}/10`}
        </span>
        <span>v{run.versionNumber}</span>
        <span>{modelName(run.model)}</span>
        {droppedCount > 0 && (
          <Badge variant="destructive">
            <TrendingDown />
            {droppedCount} dropped
          </Badge>
        )}
        <span className="text-xs text-muted-foreground sm:ml-auto">
          {formatDate(run.createdAt)} UTC · ${cost.toFixed(4)}
        </span>
      </button>

      {open && (
        <div className="space-y-3 border-t p-3">
          {run.results.map((result) => {
            const change = changes.find((c) => c.resultId === result.id)
            return (
              <div key={result.id} className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{result.snapshot.name}</span>
                  <span className="tabular-nums">
                    {result.score === null ? "Not scored" : `${result.score}/10`}
                  </span>
                  {change && change.after !== change.before && (
                    <Badge variant={change.after < change.before ? "destructive" : "secondary"}>
                      {change.after < change.before ? "Down" : "Up"} from {change.before} (v
                      {change.beforeVersion})
                    </Badge>
                  )}
                </div>
                {(result.error ?? result.reason) && (
                  <p className={result.error ? "text-destructive" : "text-muted-foreground"}>
                    {result.error ?? result.reason}
                  </p>
                )}
                {outputs && (
                  <pre className="max-h-64 overflow-auto rounded-md bg-muted/60 p-3 font-mono text-xs whitespace-pre-wrap">
                    {outputs[result.id] || "No answer saved."}
                  </pre>
                )}
              </div>
            )
          })}
          {run.results.length === 0 ? (
            <p className="text-muted-foreground">This run stopped before any result was saved.</p>
          ) : (
            !outputs && (
              <Button variant="ghost" size="sm" disabled={loading} onClick={showAnswers}>
                {loading ? "Loading…" : "Show answers"}
              </Button>
            )
          )}
        </div>
      )}
    </div>
  )
}
