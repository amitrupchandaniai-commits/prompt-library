/** The welcome card a new user sees on the dashboard until they have a prompt or dismiss it. */
export const WELCOME_COOKIE = "welcome_dismissed"

/** The cookie holds the user's id, so a second account in the same browser still gets its welcome. */
export function showWelcome(totalPrompts: number, dismissedFor: string | undefined, userId: string): boolean {
  return totalPrompts === 0 && dismissedFor !== userId
}

export type WelcomeVideo = { url: string; embedUrl: string | null }

const YOUTUBE_ID = /^[\w-]{11}$/

/**
 * The tour video from WELCOME_VIDEO_URL, or null when it isn't set or isn't an
 * https link. A YouTube link is played on the page; anything else opens in a new tab.
 */
export function welcomeVideo(raw: string | undefined): WelcomeVideo | null {
  const value = raw?.trim()
  if (!value) return null
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (url.protocol !== "https:") return null

  const host = url.hostname.replace(/^(www|m)\./, "")
  let id: string | null = null
  if (host === "youtu.be") id = url.pathname.slice(1).split("/")[0]
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    const [, kind, rest] = url.pathname.split("/")
    id = kind === "watch" ? url.searchParams.get("v") : ["embed", "shorts", "live"].includes(kind) ? rest : null
  }
  return {
    url: url.toString(),
    embedUrl: id && YOUTUBE_ID.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : null,
  }
}
