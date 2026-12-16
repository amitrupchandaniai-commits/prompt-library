const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, code: string) => {
    if (code[0] !== "#") return ENTITIES[code.toLowerCase()] ?? entity
    const point = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : ""
  })
}

/**
 * The readable text of a page or feed item, for the model to analyze. This is
 * not a sanitizer: never put the result into a page as HTML.
 */
export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(script|style|noscript|svg|template|nav|header|footer|form)\b[\s\S]*?<\/\1\s*>/gi, " ")
      .replace(/<\/?(p|div|br|li|ul|ol|h[1-6]|tr|pre|section|article|blockquote)\b[^>]*>/gi, "\n")
      .replace(/<[a-z/!][^>]*>/gi, "")
  )
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

export function pageTitle(html: string): string | null {
  const title = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]
  return title ? htmlToText(title).replace(/\s+/g, " ") || null : null
}

/** Feeds a page links to with <link rel="alternate">, as absolute URLs. */
export function linkedFeeds(html: string, pageUrl: string): string[] {
  const feeds: string[] = []
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const attribute = (name: string) => {
      const match = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"))
      return match ? decodeEntities(match[1] ?? match[2] ?? match[3] ?? "") : ""
    }
    const href = attribute("href")
    if (!/\balternate\b/i.test(attribute("rel")) || !/application\/(rss|atom)\+xml/i.test(attribute("type")) || !href) continue
    try {
      feeds.push(new URL(href, pageUrl).toString())
    } catch {
      // A broken link is the same as no link.
    }
  }
  return [...new Set(feeds)]
}
