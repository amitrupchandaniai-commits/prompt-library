import { type NextRequest } from "next/server"
import { updateSession } from "@/lib/supabase/proxy"

export async function proxy(request: NextRequest) {
  return updateSession(request)
}

export const config = {
  // These carry no session and check who is calling themselves: Stripe by its
  // signature, api/mcp and api/library by a personal access token.
  matcher: [
    "/((?!_next/static|_next/image|api/stripe/webhook|api/mcp|api/library|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
}
