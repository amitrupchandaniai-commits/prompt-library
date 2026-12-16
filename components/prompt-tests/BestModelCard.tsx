import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import type { Recommendation } from "@/lib/prompt-tests/recommend"

const formatCost = (usd: number | null) =>
  usd === null ? "Not recorded" : usd < 0.0001 ? "Under $0.0001" : `$${usd.toFixed(4)}`

export function BestModelCard({
  recommendation: { best, reason, models, version },
  currentVersion,
}: {
  recommendation: Recommendation
  currentVersion: number | undefined
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          Best model
          {best && <Badge>{best.label}</Badge>}
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {reason}
          {version !== null && version !== currentVersion && ` Scores are from version ${version}.`}
        </p>
      </CardHeader>
      <CardContent>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="pb-2 font-medium">Model</th>
              <th className="pb-2 font-medium">Test score</th>
              <th className="pb-2 text-right font-medium">Cost per run</th>
            </tr>
          </thead>
          <tbody>
            {models.map((m) => (
              <tr key={m.model} className="border-t">
                <td className="py-2">{m.label}</td>
                <td className="py-2 tabular-nums">
                  {m.score === null ? (
                    <span className="text-muted-foreground">Not tested</span>
                  ) : (
                    <>
                      {m.score.toFixed(1)}/10{" "}
                      <span className="text-muted-foreground">
                        ({m.cases} case{m.cases === 1 ? "" : "s"})
                      </span>
                    </>
                  )}
                </td>
                <td className="py-2 text-right tabular-nums">{formatCost(m.costPerRun)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  )
}
