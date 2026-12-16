import { UnsafeUrlError } from "@/lib/security/safe-url"
import { linkedFeeds, pageTitle } from "./html"
import { fetchPageItem, fetchSourceText, looksLikeFeed, parseFeed } from "./rss"

export type FoundSource = {
  name: string
  url: string
  type: "rss" | "web"
  /** Recent titles, so the admin can see it's the right site. */
  latest: string[]
}

const COMMON_FEED_PATHS = ["/feed", "/rss.xml", "/feed.xml", "/atom.xml", "/index.xml"]
const MIN_PAGE_CHARACTERS = 500

/** "example.com/blog" to "https://example.com/blog". */
export function toHttpsUrl(input: string): string {
  const trimmed = input.trim()
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
}

/**
 * Turns any address on a site into something Prompt Scout can scan: the
 * address itself if it's a feed, else a feed the page links to, else one at a
 * usual address, else the page itself. Throws with a message for the admin.
 */
export async function discoverSource(input: string): Promise<FoundSource> {
  const url = toHttpsUrl(input)
  let html: string
  try {
    html = await fetchSourceText(url)
  } catch (err) {
    if (err instanceof UnsafeUrlError) throw err
    throw new Error(`Couldn't open this address (${err instanceof Error ? err.message : "unknown error"})`)
  }
  if (looksLikeFeed(html)) return describeFeed(html, url)

  for (const feedUrl of linkedFeeds(html, url).slice(0, 3)) {
    const found = await tryFeed(feedUrl)
    if (found) return found
  }
  // Under the page first: a blog section often has its own feed.
  const { origin, pathname } = new URL(url)
  const section = pathname === "/" ? [] : ["/feed/", "/rss/"].map((path) => pathname.replace(/\/$/, "") + path)
  const guesses = await Promise.all([...section, ...COMMON_FEED_PATHS].map((path) => tryFeed(origin + path)))
  const guessed = guesses.find((found) => found !== null)
  if (guessed) return guessed

  const page = await fetchPageItem(url)
  if (page.content.length < MIN_PAGE_CHARACTERS) {
    throw new Error("No feed found, and the page has too little text to read. Try the address of its blog or feed.")
  }
  return { name: pageTitle(html) ?? new URL(url).hostname, url, type: "web", latest: [] }
}

async function tryFeed(url: string): Promise<FoundSource | null> {
  try {
    const xml = await fetchSourceText(url)
    return looksLikeFeed(xml) ? await describeFeed(xml, url) : null
  } catch {
    return null
  }
}

async function describeFeed(xml: string, url: string): Promise<FoundSource> {
  const { title, items } = await parseFeed(xml, url, 3)
  if (items.length === 0) throw new Error("This feed has no items")
  return { name: title ?? new URL(url).hostname, url, type: "rss", latest: items.map((item) => item.title) }
}
