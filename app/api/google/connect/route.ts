import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { requireAdmin } from "@/lib/dal"
import { buildAuthUrl } from "@/lib/google/oauth-client"

export const GOOGLE_OAUTH_STATE_COOKIE = "google_oauth_state"

export async function GET(request: Request) {
  // Admin only: the Google app behind Sheets and Drive sync isn't open to the
  // public, so anyone else would hit Google's test-users wall.
  // See app/api/export/route.ts for why this stays outside try/catch.
  await requireAdmin()

  try {
    const state = crypto.randomUUID()
    const cookieStore = await cookies()
    cookieStore.set(GOOGLE_OAUTH_STATE_COOKIE, state, {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      maxAge: 600,
      path: "/",
    })

    return NextResponse.redirect(buildAuthUrl(state))
  } catch (err) {
    console.error("GET /api/google/connect failed", err)
    return NextResponse.redirect(new URL("/settings?google_error=connect_failed", request.url))
  }
}
