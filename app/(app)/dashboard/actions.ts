"use server"

import { cookies } from "next/headers"
import { revalidatePath } from "next/cache"
import { requireSession } from "@/lib/dal"
import { WELCOME_COOKIE } from "@/lib/welcome"

/** Hides the welcome card for this user in this browser. */
export async function dismissWelcome(): Promise<void> {
  const user = await requireSession()
  const cookieStore = await cookies()
  cookieStore.set(WELCOME_COOKIE, user.id, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
  })
  revalidatePath("/dashboard")
}
