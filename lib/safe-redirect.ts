/**
 * Only ever redirect to a same-origin relative path after sign-in — `next`
 * comes from a query string or form field (an untrusted client-controlled
 * value), so anything else would be an open-redirect vector: an absolute URL,
 * a protocol-relative "//evil.com", or "/\evil.com" (browsers treat "\" like
 * "/"). Control characters are rejected too, since browsers strip tabs and
 * newlines from URLs ("/\t/evil.com" becomes "//evil.com"). Falls back to
 * /dashboard for anything unsafe or absent.
 */
export function safeRedirect(next: unknown, fallback = "/dashboard"): string {
  if (typeof next !== "string") return fallback
  if (!next.startsWith("/")) return fallback
  if (next.startsWith("//") || next.startsWith("/\\")) return fallback
  if (/[\u0000-\u001f\u007f\\]/.test(next)) return fallback

  // Final belt-and-braces check: resolving against a dummy origin must keep
  // that origin, or the path was smuggling in a different host.
  try {
    const resolved = new URL(next, "http://localhost")
    if (resolved.origin !== "http://localhost") return fallback
  } catch {
    return fallback
  }

  return next
}
