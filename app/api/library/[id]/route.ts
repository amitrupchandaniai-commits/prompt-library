import { getLibraryPrompt } from "@/lib/api/library"
import { authenticateApiRequest } from "@/lib/api/tokens"

/** One prompt for the Chrome extension: GET /api/library/prompt:<uuid> or pack:<uuid> */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { caller, response } = await authenticateApiRequest(request)
  if (response) return response
  try {
    const prompt = await getLibraryPrompt(caller.userId, (await params).id.replace(/%3a/i, ":"))
    return prompt
      ? Response.json({ prompt }, { headers: { "Cache-Control": "no-store" } })
      : Response.json({ error: "Prompt not found." }, { status: 404 })
  } catch (err) {
    console.error("GET /api/library/[id] failed", err)
    return Response.json({ error: "Couldn't read the prompt. Please try again." }, { status: 500 })
  }
}
