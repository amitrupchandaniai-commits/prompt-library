import { describe, expect, it } from "vitest"
import {
  assertSafeUrlSyntax,
  isBlockedIp,
  resolvePublicAddresses,
  UnsafeUrlError,
} from "@/lib/security/safe-url"

describe("isBlockedIp", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "255.255.255.255",
    "::1",
    "::",
    "fe80::1",
    "fd00::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:169.254.169.254",
    "not-an-ip",
  ])("blocks %s", (ip) => {
    expect(isBlockedIp(ip)).toBe(true)
  })

  it.each(["8.8.8.8", "1.1.1.1", "172.32.0.1", "2606:4700:4700::1111"])("allows %s", (ip) => {
    expect(isBlockedIp(ip)).toBe(false)
  })
})

describe("assertSafeUrlSyntax", () => {
  it("accepts a normal https URL", () => {
    expect(assertSafeUrlSyntax("https://example.com/feed.xml").hostname).toBe("example.com")
  })

  it.each([
    "http://example.com/feed",
    "ftp://example.com",
    "file:///etc/passwd",
    "https://user:pass@example.com",
    "https://example.com:8443/feed",
    "https://localhost/feed",
    "https://127.0.0.1/feed",
    "https://169.254.169.254/latest/meta-data",
    "https://[::1]/feed",
    "not a url",
  ])("rejects %s", (url) => {
    expect(() => assertSafeUrlSyntax(url)).toThrow(UnsafeUrlError)
  })
})

describe("resolvePublicAddresses", () => {
  const fakeLookup =
    (addresses: string[]) =>
    (_host: string, _opts: { all: true }, cb: (err: null, a: { address: string; family: number }[]) => void) =>
      cb(
        null,
        addresses.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }))
      )

  it("allows a host that resolves only to public IPs", async () => {
    await expect(resolvePublicAddresses("example.com", fakeLookup(["93.184.216.34"]))).resolves.toHaveLength(1)
  })

  it("blocks a host that resolves to a private IP (DNS rebinding style)", async () => {
    await expect(resolvePublicAddresses("evil.example", fakeLookup(["127.0.0.1"]))).rejects.toThrow(UnsafeUrlError)
  })

  it("blocks when any one of several addresses is private", async () => {
    await expect(
      resolvePublicAddresses("mixed.example", fakeLookup(["93.184.216.34", "10.0.0.5"]))
    ).rejects.toThrow(UnsafeUrlError)
  })
})
