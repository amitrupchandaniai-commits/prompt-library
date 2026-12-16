"use server"

import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { safeRedirect } from "@/lib/safe-redirect"
import { isDemoUser, DEMO_ACCOUNT_LOCKED_MESSAGE } from "@/lib/demo"
import {
  SignInSchema,
  SignUpSchema,
  MagicLinkSchema,
  ForgotPasswordSchema,
  ResetPasswordSchema,
} from "@/lib/validations/auth"

export type AuthFormState = {
  error?: string
  fieldErrors?: Record<string, string[]>
  success?: string
} | undefined

export async function signUp(
  _prevState: AuthFormState,
  formData: FormData
): Promise<AuthFormState> {
  const parsed = SignUpSchema.safeParse({
    displayName: formData.get("displayName"),
    email: formData.get("email"),
    password: formData.get("password"),
  })

  if (!parsed.success) {
    return { fieldErrors: parsed.error.flatten().fieldErrors }
  }

  const supabase = await createClient()
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: { data: { display_name: parsed.data.displayName } },
  })

  if (error) {
    return { error: error.message }
  }

  // Supabase's anti-enumeration behavior: signing up with an email that
  // already has a confirmed account returns no error and no session —
  // `identities` comes back empty as the only signal it didn't actually
  // create anything. Redirecting anyway used to send the user to a
  // protected route with no real session, where the middleware immediately
  // bounced them back to /login — looking, from their side, exactly like
  // "I signed up and it won't let me log in."
  if (data.user && data.user.identities?.length === 0) {
    return {
      error:
        "An account with this email already exists. Try signing in, or use \"Forgot password?\" if you don't remember your password.",
    }
  }

  // This project requires email confirmation, so a genuinely new signup has
  // no session yet either — same trap as above. Tell the user to confirm
  // instead of redirecting them into a session-gated page they can't reach.
  if (!data.session) {
    return { success: "Check your email to confirm your account, then sign in." }
  }

  redirect(safeRedirect(formData.get("next")))
}

export async function signIn(
  _prevState: AuthFormState,
  formData: FormData
): Promise<AuthFormState> {
  const parsed = SignInSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  })

  if (!parsed.success) {
    return { fieldErrors: parsed.error.flatten().fieldErrors }
  }

  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithPassword(parsed.data)

  if (error) {
    // Surface the real reason when it isn't a plain credentials mismatch
    // (e.g. "Email not confirmed") instead of masking every failure.
    return {
      error:
        error.code === "invalid_credentials"
          ? "Incorrect email or password."
          : error.message,
    }
  }

  redirect(safeRedirect(formData.get("next")))
}

export async function signInWithMagicLink(
  _prevState: AuthFormState,
  formData: FormData
): Promise<AuthFormState> {
  const parsed = MagicLinkSchema.safeParse({ email: formData.get("email") })

  if (!parsed.success) {
    return { fieldErrors: parsed.error.flatten().fieldErrors }
  }

  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data.email,
    options: { emailRedirectTo: `${process.env.NEXT_PUBLIC_SITE_URL ?? ""}/auth/callback` },
  })

  if (error) {
    return { error: error.message }
  }

  return { success: "Check your email for a magic sign-in link." }
}

export async function requestPasswordReset(
  _prevState: AuthFormState,
  formData: FormData
): Promise<AuthFormState> {
  const parsed = ForgotPasswordSchema.safeParse({ email: formData.get("email") })

  if (!parsed.success) {
    return { fieldErrors: parsed.error.flatten().fieldErrors }
  }

  const supabase = await createClient()
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${process.env.NEXT_PUBLIC_SITE_URL ?? ""}/auth/callback?next=/reset-password`,
  })

  if (error) {
    return { error: error.message }
  }

  // Always the same message, whether or not the email exists — avoids leaking
  // which addresses have accounts.
  return { success: "If an account exists for that email, a reset link has been sent." }
}

export async function updatePassword(
  _prevState: AuthFormState,
  formData: FormData
): Promise<AuthFormState> {
  const parsed = ResetPasswordSchema.safeParse({
    password: formData.get("password"),
    confirmPassword: formData.get("confirmPassword"),
  })

  if (!parsed.success) {
    return { fieldErrors: parsed.error.flatten().fieldErrors }
  }

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { error: "Your reset link has expired. Please request a new one." }
  }

  // App-level guard for a friendly message; the hard block is the auth.users
  // trigger in migration 0020, since a demo visitor could call the Supabase
  // Auth API directly with their session and skip this action entirely.
  if (isDemoUser(user)) {
    return { error: DEMO_ACCOUNT_LOCKED_MESSAGE }
  }

  const { error } = await supabase.auth.updateUser({ password: parsed.data.password })

  if (error) {
    return { error: error.message }
  }

  redirect("/dashboard")
}

export async function signOut() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  redirect("/login")
}
