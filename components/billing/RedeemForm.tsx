"use client"

import { useActionState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { redeemCode } from "@/app/(app)/billing-actions"

export function RedeemForm({ disabled }: { disabled: boolean }) {
  const [state, formAction, isPending] = useActionState(redeemCode, undefined)
  return (
    <form action={formAction} className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="code">Unlock code</Label>
        <Input
          id="code"
          name="code"
          required
          maxLength={40}
          autoComplete="off"
          spellCheck={false}
          placeholder="XXXX-XXXX-XXXX-XXXX"
          className="font-mono uppercase"
          disabled={disabled}
        />
      </div>
      {state?.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      <Button type="submit" disabled={disabled || isPending}>
        {isPending ? "Checking…" : "Unlock"}
      </Button>
    </form>
  )
}
