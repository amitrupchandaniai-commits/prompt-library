import "server-only"
import { cache } from "react"
import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"

export const getSession = cache(async () => {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  return user
})

export async function requireSession() {
  const user = await getSession()
  if (!user) {
    redirect("/login")
  }
  return user
}

/** Whether the signed-in user is an admin. False when nobody is signed in. */
export const isAdmin = cache(async () => {
  const user = await getSession()
  if (!user) return false
  const supabase = await createClient()
  const { data: profile } = await supabase
    .from("profiles")
    .select("is_admin")
    .eq("id", user.id)
    .single()
  return profile?.is_admin ?? false
})

export async function requireAdmin() {
  const user = await requireSession()
  if (!(await isAdmin())) {
    redirect("/dashboard")
  }
  return user
}
