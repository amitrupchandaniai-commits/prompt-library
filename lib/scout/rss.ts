import Parser from "rss-parser"
import { safeFetchText } from "@/lib/security/safe-url"

export type FeedItem = {
  title: string
  link: string
  content: string
  author?: string
  publicationDate?: string
}

const USER_AGENT = "PromptLibrary-PromptScout/0.1 (+https://prompt-library-beta-topaz.vercel.app)"

const parser = new Parser()

/**
 * Fetches an RSS/Atom feed and returns its items, newest first, capped at `limit`.
 * Source URLs are user-supplied, so the fetch goes through safeFetchText (https
 * only, public IPs only, re-checked on every redirect) rather than
 * parser.parseURL, which would follow any URL or redirect it was given.
 */
export async function fetchFeedItems(feedUrl: string, limit: number): Promise<FeedItem[]> {
  const xml = await safeFetchText(feedUrl, {
    timeoutMs: 15000,
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5",
    },
  })
  const feed = await parser.parseString(xml)

  return (feed.items ?? []).slice(0, limit).map((item) => ({
    title: item.title?.trim() || "(untitled)",
    link: item.link?.trim() || feedUrl,
    content: (item["content:encoded"] || item.content || item.contentSnippet || item.summary || "").trim(),
    author: item.creator || item.author || undefined,
    publicationDate: item.isoDate || item.pubDate || undefined,
  }))
}
