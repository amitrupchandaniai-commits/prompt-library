"use client"

import { useId, useState } from "react"
import Link from "next/link"
import { Lock } from "lucide-react"
import { Switch } from "@/components/ui/switch"
import { STYLE_FIELD } from "@/lib/writing-style"

export type StyleSwitchProps = { isPro: boolean; hasStyle: boolean }

/**
 * "Write in my style" for the Prompt Builder and Prompt Improver forms. Free
 * users see it locked. The server checks Pro again before using the profile.
 */
export function StyleSwitch({ isPro, hasStyle }: StyleSwitchProps) {
  const [on, setOn] = useState(false)
  const id = useId()
  const usable = isPro && hasStyle

  return (
    <div className="flex items-start gap-3 rounded-md border p-3">
      <Switch
        id={id}
        checked={usable && on}
        onCheckedChange={setOn}
        disabled={!usable}
        aria-describedby={`${id}-note`}
        className="mt-0.5"
      />
      {usable && on && <input type="hidden" name={STYLE_FIELD} value="on" />}
      <div className="space-y-0.5 text-sm">
        <label htmlFor={id} className="flex items-center gap-1.5 font-medium">
          {!isPro && <Lock className="size-3.5 text-muted-foreground" aria-hidden />}
          Write in my style
        </label>
        <p id={`${id}-note`} className="text-muted-foreground">
          {!isPro ? (
            <>
              A Pro feature.{" "}
              <Link href="/pricing" className="text-primary underline underline-offset-4">
                See Pricing
              </Link>
            </>
          ) : !hasStyle ? (
            <>
              Add samples of your writing in{" "}
              <Link href="/settings#writing-style" className="text-primary underline underline-offset-4">
                Settings
              </Link>{" "}
              first.
            </>
          ) : (
            "Adds your style profile, so the answers sound like you."
          )}
        </p>
      </div>
    </div>
  )
}
