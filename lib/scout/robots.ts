import { safeFetchText } from "@/lib/security/safe-url"

const AGENT = "promptlibrary-promptscout"

/** Whether a robots.txt lets Prompt Scout read `path`. The longest matching rule wins; a tie allows. */
export function isPathAllowed(robotsTxt: string, path: string): boolean {
  const groups: { agents: string[]; rules: { allow: boolean; path: string }[] }[] = []
  let readingAgents = false
  for (const line of robotsTxt.split(/\r?\n/)) {
    const match = line.replace(/#.*/, "").match(/^\s*(user-agent|allow|disallow)\s*:\s*(.*?)\s*$/i)
    if (!match) continue
    const [, key, value] = match
    if (key.toLowerCase() === "user-agent") {
      if (!readingAgents) groups.push({ agents: [], rules: [] })
      groups[groups.length - 1].agents.push(value.toLowerCase())
      readingAgents = true
    } else {
      readingAgents = false
      if (value) groups[groups.length - 1]?.rules.push({ allow: key.toLowerCase() === "allow", path: value })
    }
  }

  const ours = groups.filter((g) => g.agents.some((agent) => agent !== "*" && agent !== "" && AGENT.startsWith(agent)))
  const rules = (ours.length > 0 ? ours : groups.filter((g) => g.agents.includes("*"))).flatMap((g) => g.rules)
  const matching = rules.filter((rule) => matches(rule.path, path))
  const longest = Math.max(0, ...matching.map((rule) => rule.path.length))
  return matching.length === 0 || matching.some((rule) => rule.allow && rule.path.length === longest)
}

/** robots.txt patterns: "*" is anything, a final "$" is the end of the path. Split by hand, so no pattern can be slow. */
function matches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith("$")
  const parts = (anchored ? pattern.slice(0, -1) : pattern).split("*")
  if (!path.startsWith(parts[0])) return false
  let position = parts[0].length
  for (const part of parts.slice(1)) {
    const found = path.indexOf(part, position)
    if (found === -1) return false
    position = found + part.length
  }
  if (!anchored) return true
  return parts.length === 1 ? position === path.length : path.endsWith(parts[parts.length - 1])
}

/** No robots.txt, or one that can't be read, means allowed. */
export async function isAllowedByRobots(pageUrl: string): Promise<boolean> {
  const url = new URL(pageUrl)
  try {
    const robotsTxt = await safeFetchText(new URL("/robots.txt", url).toString(), { timeoutMs: 5000, maxBytes: 500_000 })
    return isPathAllowed(robotsTxt, url.pathname + url.search)
  } catch {
    return true
  }
}
