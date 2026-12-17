"use client"

import { useActionState, useTransition } from "react"
import { toast } from "sonner"
import { createToken, revokeToken } from "@/app/(app)/settings/token-actions"
import { CopyButton } from "@/components/prompts/CopyButton"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export type AccessToken = { id: string; name: string; hint: string; created_at: string; last_used_at: string | null }

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })

export function AccessTokens({ tokens, mcpUrl, isDemo }: { tokens: AccessToken[]; mcpUrl: string; isDemo: boolean }) {
  const [state, formAction, isCreating] = useActionState(createToken, undefined)
  const [isRevoking, startRevoke] = useTransition()

  function revoke(token: AccessToken) {
    if (!confirm(`Revoke "${token.name}"? Anything using it stops working straight away.`)) return
    startRevoke(async () => {
      const { error } = await revokeToken(token.id)
      if (error) toast.error(error)
      else toast.success("Token revoked")
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Use your library in other tools</CardTitle>
        <CardDescription>
          An access token lets Claude, Cursor or the Chrome extension search and read your prompts and unlocked packs.
          It can&apos;t change anything. Treat it like a password.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {tokens.length > 0 && (
          <ul className="divide-y rounded-md border">
            {tokens.map((token) => (
              <li key={token.id} className="flex items-center justify-between gap-3 p-3">
                <div className="min-w-0">
                  <p className="truncate font-medium">{token.name}</p>
                  <p className="text-muted-foreground">
                    Ends in {token.hint} · Created {formatDate(token.created_at)} ·{" "}
                    {token.last_used_at ? `Last used ${formatDate(token.last_used_at)}` : "Never used"}
                  </p>
                </div>
                <Button variant="outline" size="sm" disabled={isRevoking} onClick={() => revoke(token)}>
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        )}

        {isDemo ? (
          <p className="text-muted-foreground">Not available in the demo account.</p>
        ) : (
          <form action={formAction} className="space-y-2">
            <Label htmlFor="token-name">New token</Label>
            <div className="flex gap-2">
              <Input id="token-name" name="name" required maxLength={60} placeholder="e.g. Claude on my laptop" autoComplete="off" />
              <Button type="submit" disabled={isCreating}>
                {isCreating ? "Creating…" : "Create token"}
              </Button>
            </div>
            {state?.error && (
              <p role="alert" className="text-destructive">
                {state.error}
              </p>
            )}
          </form>
        )}

        {state?.token && (
          <div className="space-y-2 rounded-md border bg-muted/50 p-3">
            <p>Copy your token now. It can&apos;t be shown again.</p>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 font-mono break-all">{state.token}</code>
              <CopyButton text={state.token} message="Token copied to clipboard" />
            </div>
          </div>
        )}

        <details>
          <summary className="cursor-pointer font-medium">How to connect</summary>
          <div className="mt-3 space-y-3 text-muted-foreground">
            <p>
              Server address: <code className="font-mono break-all text-foreground">{mcpUrl}</code>
            </p>
            <p>
              <span className="text-foreground">Claude (web or desktop):</span> add a custom connector with the address
              above. For sign-in choose API key, sent as Authorization: Bearer, and paste your token.
            </p>
            <div>
              <p className="text-foreground">Claude Code:</p>
              <pre className="mt-1 overflow-x-auto rounded-md bg-muted/60 p-3 font-mono text-xs whitespace-pre-wrap">
                {`claude mcp add --transport http prompt-library ${mcpUrl} --header "Authorization: Bearer YOUR_TOKEN"`}
              </pre>
            </div>
            <div>
              <p className="text-foreground">Cursor (mcp.json):</p>
              <pre className="mt-1 overflow-x-auto rounded-md bg-muted/60 p-3 font-mono text-xs whitespace-pre-wrap">
                {JSON.stringify(
                  { mcpServers: { "prompt-library": { url: mcpUrl, headers: { Authorization: "Bearer YOUR_TOKEN" } } } },
                  null,
                  2
                )}
              </pre>
            </div>
            <p>
              <span className="text-foreground">ChatGPT:</span> it can&apos;t connect with an access token yet. Use the
              Chrome extension to insert prompts there.
            </p>
          </div>
        </details>
      </CardContent>
    </Card>
  )
}
