"use client"

import { useActionState } from "react"
import { Button } from "@/components/ui/button"
import type { BillingFormState } from "@/app/(app)/billing-actions"

/** One button that runs a billing action and shows its error underneath. */
export function BillingForm({
  action,
  fields = {},
  label,
  variant,
}: {
  action: (prev: BillingFormState, formData: FormData) => Promise<BillingFormState>
  fields?: Record<string, string>
  label: string
  variant?: React.ComponentProps<typeof Button>["variant"]
}) {
  const [state, formAction, isPending] = useActionState(action, undefined)
  return (
    <form action={formAction} className="space-y-2">
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <Button type="submit" variant={variant} disabled={isPending}>
        {isPending ? "Opening…" : label}
      </Button>
      {state?.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
    </form>
  )
}
