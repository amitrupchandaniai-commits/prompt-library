import "server-only"
import { createHash, randomBytes } from "node:crypto"
import { createServiceClient } from "@/lib/supabase/service"

export const MAX_TOKENS_PER_USER = 10
export const REQUESTS_PER_MINUTE = 60
const PREFIX = "pl_"

/** 256 random bits. Shown to the user once; only its hash is stored. */
export function generateApiToken(): string {
  return PREFIX + randomBytes(32).toString("base64url")
}

export function hashApiToken(token: string): string {
  return createHash("sha256").update(token).digest("hex")
}

export type ApiCaller = { userId: string; token: string }

const refuse = (status: number, error: string, headers: Record<string, string> = {}) =>
  Response.json({ error }, { status, headers: { "Cache-Control": "no-store", ...headers } })

/**
 * Who is calling, from the Authorization header, or the response to send
 * instead. These routes have no session: proxy.ts skips them, so this check is
 * all that protects them. If the token can't be checked, nothing is returned.
 */
export async function authenticateApiRequest(
  request: Request
): Promise<{ caller: ApiCaller; response?: undefined } | { caller?: undefined; response: Response }> {
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1]
  const unauthorized = () =>
    ({ response: refuse(401, "Missing or revoked access token. Create one in Settings.", { "WWW-Authenticate": "Bearer" }) })
  if (!token?.startsWith(PREFIX)) return unauthorized()

  const { data, error } = await createServiceClient().rpc("use_api_token", {
    p_token_hash: hashApiToken(token),
    p_per_minute: REQUESTS_PER_MINUTE,
  })
  if (error) {
    console.error("use_api_token failed", error)
    return { response: refuse(503, "Couldn't check the access token. Please try again.") }
  }
  const result = data as { user_id: string; allowed: boolean; retry_after: number } | null
  if (!result) return unauthorized()
  if (!result.allowed) {
    return {
      response: refuse(429, `Too many requests. Try again in ${result.retry_after} seconds.`, {
        "Retry-After": String(result.retry_after),
      }),
    }
  }
  return { caller: { userId: result.user_id, token } }
}
