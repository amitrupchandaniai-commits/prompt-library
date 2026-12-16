import Parser from "rss-parser"
import { safeFetchText } from "@/lib/security/safe-url"
import { htmlToText, pageTitle } from "./html"
import { isAllowedByRobots } from "./robots"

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
 * Source URLs are user-supplied, so every fetch goes through safeFetchText
 * (https only, public IPs only, re-checked on every redirect) rather than
 * parser.parseURL, which would follow any URL or redirect it was given.
 */
export function fetchSourceText(url: string): Promise<string> {
  return safeFetchText(url, {
    timeoutMs: 15000,
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5",
    },
  })
}

export const looksLikeFeed = (text: string) => /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<\?[^>]*>\s*)*<(rss|feed|rdf:RDF)\b/i.test(text.slice(0, 5000))

export async function parseFeed(xml: string, feedUrl: string, limit: number): Promise<{ title: string | null; items: FeedItem[] }> {
  const feed = await parser.parseString(xml)
  return {
    title: feed.title?.trim() || null,
    items: (feed.items ?? []).slice(0, limit).map((item) => ({
      title: item.title?.trim() || "(untitled)",
      link: item.link?.trim() || feedUrl,
      content: (item["content:encoded"] || item.content || item.contentSnippet || item.summary || "").trim(),
      author: item.creator || item.author || undefined,
      publicationDate: item.isoDate || item.pubDate || undefined,
    })),
  }
}

/** A feed's items, newest first, capped at `limit`. */
export async function fetchFeedItems(feedUrl: string, limit: number): Promise<FeedItem[]> {
  return (await parseFeed(await fetchSourceText(feedUrl), feedUrl, limit)).items
}

/** One web page as a single item. Pages are read only where robots.txt allows it. */
export async function fetchPageItem(url: string): Promise<FeedItem> {
  if (!(await isAllowedByRobots(url))) throw new Error("This site's robots.txt doesn't allow reading the page")
  const html = await fetchSourceText(url)
  return { title: pageTitle(html) ?? url, link: url, content: htmlToText(html) }
}
