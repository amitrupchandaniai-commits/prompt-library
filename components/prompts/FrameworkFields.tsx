"use client"

import { useState } from "react"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  cleanParts,
  FRAMEWORK_LIST,
  FRAMEWORKS,
  isFrameworkId,
  MAX_PART_LENGTH,
  partFieldName,
  type FrameworkId,
} from "@/lib/frameworks"

/** One labelled field per part of a framework. Shared by the Builder and the prompt form. */
export function FrameworkPartFields({
  framework,
  values,
  onChange,
  markRequired = false,
}: {
  framework: FrameworkId
  values: Record<string, string>
  onChange: (key: string, value: string) => void
  markRequired?: boolean
}) {
  const { parts, requiredPart } = FRAMEWORKS[framework]
  return (
    <div className="space-y-4">
      {parts.map((part) => {
        const name = partFieldName(part.key)
        const required = markRequired && part.key === requiredPart
        return (
          <div key={part.key} className="space-y-2">
            <Label htmlFor={name}>
              {part.label}
              {required && <span className="text-xs font-normal text-muted-foreground">(required)</span>}
            </Label>
            <Textarea
              id={name}
              name={name}
              rows={2}
              maxLength={MAX_PART_LENGTH}
              placeholder={part.placeholder}
              value={values[part.key] ?? ""}
              onChange={(e) => onChange(part.key, e.target.value)}
              required={required}
            />
          </div>
        )
      })}
    </div>
  )
}

/** Framework picker for the create/edit form. Values shared between frameworks (e.g. Role) carry over. */
export function FrameworkFields({
  defaultFramework,
  defaultParts,
}: {
  defaultFramework?: string | null
  defaultParts?: unknown
}) {
  const initial = isFrameworkId(defaultFramework) ? defaultFramework : null
  const [framework, setFramework] = useState<FrameworkId | null>(initial)
  const [values, setValues] = useState<Record<string, string>>(initial ? cleanParts(initial, defaultParts) : {})

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="framework">Framework</Label>
        <Select
          name="framework"
          items={[
            { value: "none", label: "No framework" },
            ...FRAMEWORK_LIST.map((f) => ({ value: f.id, label: f.name })),
          ]}
          value={framework ?? "none"}
          onValueChange={(value) => setFramework(isFrameworkId(value) ? value : null)}
        >
          <SelectTrigger id="framework" className="w-full sm:w-64">
            <SelectValue placeholder="No framework" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">No framework</SelectItem>
            {FRAMEWORK_LIST.map((f) => (
              <SelectItem key={f.id} value={f.id}>
                {f.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {framework && (
        <div className="space-y-4 rounded-md border p-4">
          <p className="text-xs text-muted-foreground">
            Saved with the prompt for reference and filtering. Editing these doesn&apos;t change the
            prompt text above.
          </p>
          <FrameworkPartFields
            framework={framework}
            values={values}
            onChange={(key, value) => setValues((prev) => ({ ...prev, [key]: value }))}
          />
        </div>
      )}
    </div>
  )
}
