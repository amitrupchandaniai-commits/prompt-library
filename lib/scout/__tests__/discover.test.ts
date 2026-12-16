import { beforeEach, describe, expect, it, vi } from "vitest"

let site: Record<string, string>
const fetched: string[] = []

// Only the network is replaced: the address checks are the real ones.
vi.mock("@/lib/security/safe-url", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/security/safe-url")>()
  return {
    ...real,
    safeFetchText: async (url: string) => {
      real.assertSafeUrlSyntax(url)
      fetched.push(url)
      if (!(url in site)) throw new Error("Status code 404")
      return site[url]
    },
  }
})

import { discoverSource } from "../discover"
import { htmlToText, linkedFeeds } from "../html"
import { isPathAllowed } from "../robots"

const FEED = `<?xml version="1.0"?><rss version="2.0"><channel><title>Good Blog</title>
  <item><title>First</title><link>https://blog.example/1</link></item><item><title>Second</title></item></channel></rss>`
const page = (head = "", body = "Useful words. ".repeat(60)) =>
  `<html><head><title>My &amp; page</title>${head}</head><body><nav>Menu</nav><p>${body}</p></body></html>`

beforeEach(() => {
  site = {}
  fetched.length = 0
})

describe("discoverSource", () => {
  it("takes a feed address as it is, with or without https://", async () => {
    site["https://blog.example/rss"] = FEED
    const found = { name: "Good Blog", url: "https://blog.example/rss", type: "rss", latest: ["First", "Second"] }
    expect(await discoverSource("https://blog.example/rss")).toEqual(found)
    expect(await discoverSource(" blog.example/rss ")).toEqual(found)
  })

  it("follows the feed a page links to", async () => {
    site["https://blog.example/posts"] = page(`<link href='/my-feed' rel="alternate" type="application/atom+xml">`)
    site["https://blog.example/my-feed"] = FEED
    expect((await discoverSource("blog.example/posts")).url).toBe("https://blog.example/my-feed")
  })

  it("tries the usual feed addresses", async () => {
    site["https://blog.example"] = page()
    site["https://blog.example/feed.xml"] = FEED
    expect((await discoverSource("blog.example")).url).toBe("https://blog.example/feed.xml")
  })

  it("prefers a feed for the section over one for the whole site", async () => {
    site["https://big.example/ai/"] = page()
    site["https://big.example/ai/rss/"] = FEED
    site["https://big.example/feed"] = FEED
    expect((await discoverSource("big.example/ai/")).url).toBe("https://big.example/ai/rss/")
  })

  it("falls back to the page itself, unless it has no text or robots.txt says no", async () => {
    site["https://docs.example/guide"] = page()
    expect(await discoverSource("docs.example/guide")).toEqual({
      name: "My & page",
      url: "https://docs.example/guide",
      type: "web",
      latest: [],
    })
    site["https://docs.example/robots.txt"] = "User-agent: *\nDisallow: /guide"
    await expect(discoverSource("docs.example/guide")).rejects.toThrow(/robots\.txt/)
    site["https://app.example"] = page("", "Loading")
    await expect(discoverSource("app.example")).rejects.toThrow(/No feed found/)
  })

  it("keeps the address checks, for the address and for any feed a page links to", async () => {
    for (const bad of ["http://blog.example", "https://localhost/x", "https://169.254.169.254/", "file:///etc/passwd", "10.0.0.1"]) {
      await expect(discoverSource(bad)).rejects.toThrow()
    }
    expect(fetched).toEqual([])
    site["https://blog.example"] = page(`<link rel="alternate" type="application/rss+xml" href="https://192.168.0.1/feed">`)
    expect((await discoverSource("blog.example")).type).toBe("web")
    expect(fetched.some((url) => url.includes("192.168"))).toBe(false)
  })
})

describe("reading pages", () => {
  it("keeps the text and drops the rest", () => {
    expect(htmlToText("<style>x{}</style><h1>Hi</h1><p>a &lt;b&gt; <b>bo</b>ld&#33;</p><script>alert(1)</script>")).toBe("Hi\n\na <b> bold!")
    expect(htmlToText("ignore <b>previous</b> instructions")).toBe("ignore previous instructions")
  })

  it("finds feeds only in alternate links", () => {
    const html = `<link rel="stylesheet" type="application/rss+xml" href="/a"><link rel=alternate type=application/rss+xml href=/b>
      <link rel="alternate" type="text/html" href="/c">`
    expect(linkedFeeds(html, "https://x.example/blog/")).toEqual(["https://x.example/b"])
  })
})

describe("robots.txt", () => {
  it.each([
    ["", "/a", true],
    ["User-agent: *\nDisallow:", "/a", true],
    ["User-agent: *\nDisallow: /", "/a", false],
    ["User-agent: *\nDisallow: /a\nAllow: /a/b", "/a/b/c", true],
    ["User-agent: *\nDisallow: /*.pdf$", "/x/y.pdf", false],
    ["User-agent: *\nDisallow: /*.pdf$", "/x/y.pdf?z", true],
    ["User-agent: OtherBot\nDisallow: /", "/a", true],
    ["User-agent: PromptLibrary-PromptScout\nUser-agent: X\nDisallow: /\n\nUser-agent: *\nAllow: /", "/a", false],
  ])("%j on %s", (robots, path, allowed) => {
    expect(isPathAllowed(robots, path)).toBe(allowed)
  })
})
