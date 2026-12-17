import { createMcpHandler } from "@modelcontextprotocol/server"
import { createLibraryMcpServer } from "@/lib/api/mcp"
import { authenticateApiRequest } from "@/lib/api/tokens"

/** Read-only MCP server (docs/CONNECT_OTHER_TOOLS.md). Every request carries a personal access token. */
async function handle(request: Request) {
  const { caller, response } = await authenticateApiRequest(request)
  if (response) return response
  return createMcpHandler(() => createLibraryMcpServer(caller.userId)).fetch(request)
}

export { handle as GET, handle as POST, handle as DELETE }
