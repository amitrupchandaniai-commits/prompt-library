import { describe, expect, it } from "vitest"
import { showWelcome, welcomeVideo } from "@/lib/welcome"

describe("showWelcome", () => {
  it("shows the card to a user with no prompts", () => {
    expect(showWelcome(0, undefined, "u1")).toBe(true)
  })

  it("hides it once they have a prompt", () => {
    expect(showWelcome(1, undefined, "u1")).toBe(false)
  })

  it("hides it once they dismiss it, but not for another account in the same browser", () => {
    expect(showWelcome(0, "u1", "u1")).toBe(false)
    expect(showWelcome(0, "u1", "u2")).toBe(true)
  })
})

describe("welcomeVideo", () => {
  it("is off when the setting is missing or empty", () => {
    expect(welcomeVideo(undefined)).toBeNull()
    expect(welcomeVideo("")).toBeNull()
    expect(welcomeVideo("   ")).toBeNull()
  })

  it("plays every kind of YouTube link on the page", () => {
    const embedUrl = "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"
    for (const url of [
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      "https://youtube.com/watch?v=dQw4w9WgXcQ&t=10s",
      "https://youtu.be/dQw4w9WgXcQ?si=abc",
      "https://m.youtube.com/watch?v=dQw4w9WgXcQ",
      "https://www.youtube.com/embed/dQw4w9WgXcQ",
      "https://www.youtube.com/shorts/dQw4w9WgXcQ",
      " https://youtu.be/dQw4w9WgXcQ ",
    ]) {
      expect(welcomeVideo(url)?.embedUrl, url).toBe(embedUrl)
    }
  })

  it("links to any other https video instead of embedding it", () => {
    expect(welcomeVideo("https://vimeo.com/123456")).toEqual({ url: "https://vimeo.com/123456", embedUrl: null })
    expect(welcomeVideo("https://www.youtube.com/@somechannel")?.embedUrl).toBeNull()
    expect(welcomeVideo("https://www.youtube.com/watch?v=bad")?.embedUrl).toBeNull()
  })

  it("ignores anything that isn't an https link", () => {
    expect(welcomeVideo("http://youtu.be/dQw4w9WgXcQ")).toBeNull()
    expect(welcomeVideo("javascript:alert(1)")).toBeNull()
    expect(welcomeVideo("not a link")).toBeNull()
  })
})
