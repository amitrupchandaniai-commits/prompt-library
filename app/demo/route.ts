import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"

/**
 * Public entry point into a fully interactive, isolated demo account — for
 * handing the app to an external reviewer without them needing to sign up.
 * Signs the visitor's browser into a real session for a dedicated demo user
 * (scripts/create-demo-user.mjs), so every existing page/action just works
 * unmodified — no separate "demo mode" branching anywhere else in the app.
 * Gated behind DEMO_MODE_ENABLED so it's easy to flip off when done sharing.
 */
export async function GET(request: Request) {
  if (process.env.DEMO_MODE_ENABLED !== "true") {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }

  const email = process.env.DEMO_USER_EMAIL
  const password = process.env.DEMO_USER_PASSWORD
  if (!email || !password) {
    return NextResponse.json({ error: "Demo mode is misconfigured" }, { status: 500 })
  }

  try {
    const supabase = await createClient()
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) throw error

    return NextResponse.redirect(new URL("/dashboard", request.url))
  } catch (err) {
    console.error("GET /demo failed", err)
    return NextResponse.redirect(new URL("/login", request.url))
  }
}
