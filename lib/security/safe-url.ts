import { BlockList, isIP } from "node:net"
import { lookup as dnsLookup, type LookupAddress } from "node:dns"
import https from "node:https"

/**
 * SSRF guard for server-side fetches of user-supplied URLs (Prompt Scout
 * sources). Only https is allowed, and the host must resolve to public IPs
 * only — never loopback, private, link-local (incl. cloud metadata at
 * 169.254.169.254), CGNAT, multicast or reserved ranges. The check runs at
 * connect time (custom DNS lookup on the socket) on every redirect hop, so a
 * DNS-rebinding host or a redirect to an internal address is still blocked.
 */

const blocked = new BlockList()
// IPv4
for (const [net, prefix] of [
  ["0.0.0.0", 8], // "this" network
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // CGNAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local / cloud metadata
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // TEST-NET-1
  ["192.88.99.0", 24], // 6to4 relay
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // TEST-NET-2
  ["203.0.113.0", 24], // TEST-NET-3
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved + broadcast
] as const) {
  blocked.addSubnet(net, prefix, "ipv4")
}
// IPv6
for (const [net, prefix] of [
  ["::", 128], // unspecified
  ["::1", 128], // loopback
  ["64:ff9b::", 96], // NAT64 (embeds IPv4)
  ["64:ff9b:1::", 48], // local-use NAT64
  ["100::", 64], // discard
  ["2001::", 32], // Teredo
  ["2001:db8::", 32], // documentation
  ["2002::", 16], // 6to4 (embeds IPv4)
  ["fc00::", 7], // unique local
  ["fe80::", 10], // link-local
  ["fec0::", 10], // site-local (deprecated)
  ["ff00::", 8], // multicast
] as const) {
  blocked.addSubnet(net, prefix, "ipv6")
}

/** True when `ip` is a literal IP address in a non-public range. */
export function isBlockedIp(ip: string): boolean {
  const family = isIP(ip)
  if (family === 4) return blocked.check(ip, "ipv4")
  if (family === 6) {
    const lower = ip.toLowerCase()
    // IPv4-mapped / IPv4-compatible IPv6 (::ffff:10.0.0.1, ::ffff:a00:1, ::10.0.0.1)
    const mapped = lower.match(/^::(?:ffff:(?:0{1,4}:)?)?(\d{1,3}(?:\.\d{1,3}){3})$/)
    if (mapped) return blocked.check(mapped[1], "ipv4")
    const mappedHex = lower.match(/^::(?:ffff:)?([0-9a-f]{1,4}):([0-9a-f]{1,4})$/)
    if (mappedHex) {
      const hi = parseInt(mappedHex[1], 16)
      const lo = parseInt(mappedHex[2], 16)
      return blocked.check(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`, "ipv4")
    }
    return blocked.check(lower, "ipv6")
  }
  return true // not an IP at all — treat as unsafe
}

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "UnsafeUrlError"
  }
}

/** Syntax-level check: https only, no credentials, no non-default port, no literal private IP. */
export function assertSafeUrlSyntax(raw: string): URL {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new UnsafeUrlError("Enter a valid URL")
  }
  if (url.protocol !== "https:") throw new UnsafeUrlError("Only https:// URLs are allowed")
  if (url.username || url.password) throw new UnsafeUrlError("URLs with credentials aren't allowed")
  if (url.port && url.port !== "443") throw new UnsafeUrlError("Only the default https port is allowed")

  const host = url.hostname.replace(/^\[|\]$/g, "")
  if (!host) throw new UnsafeUrlError("Enter a valid URL")
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new UnsafeUrlError("That host isn't allowed")
  }
  if (isIP(host) && isBlockedIp(host)) throw new UnsafeUrlError("That address isn't allowed")
  return url
}

type LookupFn = (
  hostname: string,
  options: { all: true },
  callback: (err: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void
) => void

const defaultLookup: LookupFn = (hostname, options, callback) => dnsLookup(hostname, options, callback)

/** Resolves `hostname` and fails if ANY address is non-public (no partial trust). */
export function resolvePublicAddresses(hostname: string, lookup: LookupFn = defaultLookup): Promise<LookupAddress[]> {
  return new Promise((resolve, reject) => {
    if (isIP(hostname)) {
      if (isBlockedIp(hostname)) return reject(new UnsafeUrlError("That address isn't allowed"))
      return resolve([{ address: hostname, family: isIP(hostname) }])
    }
    lookup(hostname, { all: true }, (err, addresses) => {
      if (err) return reject(new UnsafeUrlError(`Couldn't resolve ${hostname}`))
      if (!addresses.length) return reject(new UnsafeUrlError(`Couldn't resolve ${hostname}`))
      if (addresses.some((a) => isBlockedIp(a.address))) {
        return reject(new UnsafeUrlError("That host resolves to a private or reserved address"))
      }
      resolve(addresses)
    })
  })
}

/** Full pre-flight check for a user-supplied URL: syntax + DNS resolution. */
export async function assertSafePublicUrl(raw: string): Promise<URL> {
  const url = assertSafeUrlSyntax(raw)
  await resolvePublicAddresses(url.hostname.replace(/^\[|\]$/g, ""))
  return url
}

const MAX_REDIRECTS = 5

/**
 * GETs a user-supplied URL as text with the SSRF guard applied at connect
 * time on every hop. Redirects are followed manually (each target re-checked),
 * and the body is capped at `maxBytes`.
 */
export async function safeFetchText(
  raw: string,
  { timeoutMs = 15000, maxBytes = 5 * 1024 * 1024, headers = {} as Record<string, string> } = {}
): Promise<string> {
  let current = raw
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const url = assertSafeUrlSyntax(current)
    const result = await requestOnce(url, { timeoutMs, maxBytes, headers })
    if (result.kind === "body") return result.body
    current = new URL(result.location, url).toString()
  }
  throw new UnsafeUrlError("Too many redirects")
}

function requestOnce(
  url: URL,
  opts: { timeoutMs: number; maxBytes: number; headers: Record<string, string> }
): Promise<{ kind: "body"; body: string } | { kind: "redirect"; location: string }> {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: opts.headers,
        timeout: opts.timeoutMs,
        // Pin the connection to an address we've just validated — the socket
        // connects to whatever this returns, so there's no rebinding window.
        lookup: (hostname, options, callback) => {
          resolvePublicAddresses(hostname)
            .then((addresses) => {
              if ((options as { all?: boolean }).all) {
                ;(callback as unknown as (e: null, a: LookupAddress[]) => void)(null, addresses)
              } else {
                callback(null, addresses[0].address, addresses[0].family)
              }
            })
            .catch((err) => callback(err, "", 0))
        },
      },
      (res) => {
        const status = res.statusCode ?? 0
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume()
          return resolve({ kind: "redirect", location: res.headers.location })
        }
        if (status < 200 || status >= 300) {
          res.resume()
          return reject(new Error(`Status code ${status}`))
        }
        const chunks: Buffer[] = []
        let size = 0
        res.on("data", (chunk: Buffer) => {
          size += chunk.length
          if (size > opts.maxBytes) {
            req.destroy(new Error("Response too large"))
            return
          }
          chunks.push(chunk)
        })
        res.on("end", () => resolve({ kind: "body", body: Buffer.concat(chunks).toString("utf8") }))
        res.on("error", reject)
      }
    )
    req.on("timeout", () => req.destroy(new Error("Request timed out")))
    req.on("error", reject)
  })
}
