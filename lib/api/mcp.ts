import "server-only"
import { McpServer } from "@modelcontextprotocol/server"
import * as z from "zod"
import { getLibraryPrompt, searchLibrary } from "./library"
import { recordPromptUse } from "./uses"

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }

const json = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] })
const failed = (text: string) => ({ content: [{ type: "text" as const, text }], isError: true })

/** One server per request, tied to the user whose token was sent. It can only read. */
export function createLibraryMcpServer(userId: string): McpServer {
  const server = new McpServer(
    { name: "prompt-library", title: "Prompt Library", version: "1.0.0" },
    {
      instructions:
        "Searches and reads the user's saved prompts and the prompt packs they've unlocked. Find a prompt with search_prompts, then read it with get_prompt. Before using a prompt, replace each {{VARIABLE}} in its text, asking the user for values you don't know.",
    }
  )

  server.registerTool(
    "search_prompts",
    {
      title: "Search prompts",
      description:
        "Search the user's own prompts and their unlocked pack prompts. Finds prompts that contain every word. Leave query empty to list the most recently updated ones. Returns ids for get_prompt.",
      inputSchema: z.object({
        query: z.string().max(200).default("").describe("Words to look for, e.g. 'review reply'"),
        limit: z.number().int().min(1).max(50).default(20),
      }),
      annotations: READ_ONLY,
    },
    async ({ query, limit }) => {
      try {
        return json({ prompts: await searchLibrary(userId, query, limit) })
      } catch (err) {
        console.error("MCP search_prompts failed", err)
        return failed("The search didn't work. Please try again.")
      }
    }
  )

  server.registerTool(
    "get_prompt",
    {
      title: "Get a prompt",
      description: "Get one prompt's full text, its {{VARIABLES}}, an example input and a tip.",
      inputSchema: z.object({ id: z.string().max(60).describe("An id from search_prompts, e.g. 'prompt:…' or 'pack:…'") }),
      annotations: READ_ONLY,
    },
    async ({ id }) => {
      try {
        const prompt = await getLibraryPrompt(userId, id)
        if (!prompt) return failed("There's no prompt with that id in this library.")
        await recordPromptUse(userId, id, "mcp")
        return json(prompt)
      } catch (err) {
        console.error("MCP get_prompt failed", err)
        return failed("Couldn't read the prompt. Please try again.")
      }
    }
  )

  return server
}
