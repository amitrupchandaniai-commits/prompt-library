"use client"

import { useActionState, useState } from "react"
import { createCodeBatch } from "@/app/(app)/admin/codes/actions"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { EDITION_LABELS } from "@/lib/billing/plans"

type Option = { value: string; label: string }

const CHANNELS: Option[] = [
  { value: "etsy", label: "Etsy" },
  { value: "gumroad", label: "Gumroad" },
  { value: "other", label: "Other" },
]

function SelectField({
  name,
  label,
  options,
  value,
  onChange,
}: {
  name: string
  label: string
  options: Option[]
  value: string
  onChange: (value: string) => void
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={name}>{label}</Label>
      <Select name={name} items={options} value={value} onValueChange={(v) => v && onChange(v)}>
        <SelectTrigger id={name} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

function downloadCsv(label: string, codes: string[]) {
  const url = URL.createObjectURL(new Blob([["code", ...codes].join("\n") + "\n"], { type: "text/csv" }))
  const link = document.createElement("a")
  link.href = url
  link.download = `${label.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-codes.csv`
  link.click()
  URL.revokeObjectURL(url)
}

export function CodeBatchForm({ packs }: { packs: { id: string; name: string; hasKits: boolean }[] }) {
  const [state, formAction, isPending] = useActionState(createCodeBatch, undefined)
  const [packId, setPackId] = useState(packs[0].id)
  const [channel, setChannel] = useState("etsy")
  const [edition, setEdition] = useState("core")
  const [label, setLabel] = useState("")
  const [quantity, setQuantity] = useState("50")
  const hasKits = packs.find((p) => p.id === packId)?.hasKits ?? false

  return (
    <div className="space-y-4">
      <form action={formAction} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="label">Batch name</Label>
            <Input
              id="label"
              name="label"
              required
              maxLength={120}
              placeholder="e.g. Etsy January"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="quantity">How many codes</Label>
            <Input
              id="quantity"
              name="quantity"
              type="number"
              min={1}
              max={500}
              required
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
          </div>
          <SelectField
            name="packId"
            label="Pack"
            options={packs.map((p) => ({ value: p.id, label: p.name }))}
            value={packId}
            onChange={setPackId}
          />
          <SelectField
            name="edition"
            label="Edition"
            options={[
              { value: "core", label: EDITION_LABELS.core },
              ...(hasKits ? [{ value: "kit", label: EDITION_LABELS.kit }] : []),
            ]}
            value={hasKits ? edition : "core"}
            onChange={setEdition}
          />
          <SelectField name="channel" label="Sold on" options={CHANNELS} value={channel} onChange={setChannel} />
        </div>
        {state?.error && (
          <p role="alert" className="text-sm text-destructive">
            {state.error}
          </p>
        )}
        <Button type="submit" disabled={isPending}>
          {isPending ? "Creating…" : "Create codes"}
        </Button>
      </form>

      {state?.codes && (
        <div className="space-y-3 rounded-md border p-4">
          <p role="status" className="text-sm font-medium">
            {state.codes.length} code{state.codes.length === 1 ? "" : "s"} ready. Download them now: they can&apos;t be
            shown again.
          </p>
          <textarea
            readOnly
            aria-label="New unlock codes"
            rows={6}
            value={state.codes.join("\n")}
            className="w-full rounded-md border bg-muted/40 p-3 font-mono text-sm"
          />
          <Button variant="outline" onClick={() => downloadCsv(state.label ?? "unlock", state.codes ?? [])}>
            Download CSV
          </Button>
        </div>
      )}
    </div>
  )
}
