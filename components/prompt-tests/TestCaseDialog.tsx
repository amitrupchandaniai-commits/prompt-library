"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"
import { saveTestCase } from "@/app/(app)/prompts/test-actions"
import { splitLines } from "@/lib/validations/prompt-tests"
import type { TestCase } from "@/lib/queries/prompt-tests"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"

const CRITERIA = [
  {
    key: "expectedPoints",
    label: "Expected points",
    placeholder: "Apologises for the delay\nOffers a refund or a replacement",
  },
  {
    key: "bannedContent",
    label: "Banned content",
    placeholder: "Blames the customer\nPromises a delivery date",
  },
  { key: "formatRules", label: "Format rules", placeholder: "Under 120 words\nEnds with a question" },
] as const

/** Mount with a `key` per case so the fields start from that case. */
export function TestCaseDialog({
  promptId,
  variables,
  testCase,
  onClose,
}: {
  promptId: string
  variables: string[]
  testCase: TestCase | null
  onClose: () => void
}) {
  const [name, setName] = useState(testCase?.name ?? "")
  const [inputValues, setInputValues] = useState<Record<string, string>>(testCase?.inputValues ?? {})
  const [inputText, setInputText] = useState(testCase?.inputText ?? "")
  const [criteria, setCriteria] = useState({
    expectedPoints: testCase?.expectedPoints.join("\n") ?? "",
    bannedContent: testCase?.bannedContent.join("\n") ?? "",
    formatRules: testCase?.formatRules.join("\n") ?? "",
  })
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  function save() {
    startTransition(async () => {
      try {
        const result = await saveTestCase(promptId, testCase?.id ?? null, {
          name,
          // Only variables the prompt still uses.
          inputValues: Object.fromEntries(variables.map((v) => [v, inputValues[v] ?? ""])),
          inputText,
          expectedPoints: splitLines(criteria.expectedPoints),
          bannedContent: splitLines(criteria.bannedContent),
          formatRules: splitLines(criteria.formatRules),
        })
        if (result.error) {
          setError(result.error)
          return
        }
        toast.success("Test case saved")
        onClose()
      } catch {
        setError("Couldn't save the test case. Please try again.")
      }
    })
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{testCase ? "Edit test case" : "New test case"}</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="test-name">Name</Label>
            <Input
              id="test-name"
              value={name}
              maxLength={120}
              placeholder="e.g. Late delivery complaint"
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>

          {variables.map((variable) => (
            <div key={variable} className="space-y-2">
              <Label htmlFor={`test-var-${variable}`}>{variable}</Label>
              <Textarea
                id={`test-var-${variable}`}
                rows={2}
                value={inputValues[variable] ?? ""}
                onChange={(e) => setInputValues((prev) => ({ ...prev, [variable]: e.target.value }))}
                required
              />
            </div>
          ))}

          <div className="space-y-2">
            <Label htmlFor="test-input">
              {variables.length > 0 ? "Extra input (optional)" : "Sample input"}
            </Label>
            <Textarea
              id="test-input"
              rows={3}
              value={inputText}
              placeholder="Added after the prompt text"
              onChange={(e) => setInputText(e.target.value)}
            />
          </div>

          {CRITERIA.map(({ key, label, placeholder }) => (
            <div key={key} className="space-y-2">
              <Label htmlFor={`test-${key}`}>
                {label}
                <span className="text-xs font-normal text-muted-foreground">(one per line)</span>
              </Label>
              <Textarea
                id={`test-${key}`}
                rows={3}
                value={criteria[key]}
                placeholder={placeholder}
                onChange={(e) => setCriteria((prev) => ({ ...prev, [key]: e.target.value }))}
              />
            </div>
          ))}

          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? "Saving…" : "Save test case"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
