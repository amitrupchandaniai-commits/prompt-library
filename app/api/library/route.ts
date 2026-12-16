import { searchLibrary } from "@/lib/api/library"
import { authenticateApiRequest } from "@/lib/api/tokens"

/** Search for the Chrome extension: GET /api/library?q=words */
export async function GET(request: Request) {
  const { caller, response } = await authenticateApiRequest(request)
  if (response) return response
  try {
    const prompts = await searchLibrary(caller.userId, new URL(request.url).searchParams.get("q") ?? "")
    return Response.json({ prompts }, { headers: { "Cache-Control": "no-store" } })
  } catch (err) {
    console.error("GET /api/library failed", err)
    return Response.json({ error: "The search didn't work. Please try again." }, { status: 500 })
  }
}
