# Use the library in other tools

An access token lets another tool search and read a user's own prompts and the pack prompts they've unlocked. It can't change the library. Reading a prompt through MCP, or inserting one with the extension, counts as a use.

## Connect

Create a token in **Settings → Use your library in other tools**. It's shown once.

| Tool | How |
|---|---|
| Claude (web, desktop) | Add a custom connector with `https://<site>/api/mcp`. Sign-in: API key, sent as `Authorization: Bearer`. |
| Claude Code | `claude mcp add --transport http prompt-library https://<site>/api/mcp --header "Authorization: Bearer <token>"` |
| Cursor | `mcp.json`: `{"mcpServers": {"prompt-library": {"url": "https://<site>/api/mcp", "headers": {"Authorization": "Bearer <token>"}}}}` |
| Chrome | The extension in `extension/`. Paste the token when it asks. |
| ChatGPT | Not possible with a token. OpenAI's docs say ChatGPT can't send custom API keys: it needs an OAuth sign-in, and custom connections are limited to Business, Enterprise and Edu. Use the Chrome extension instead. |

In Claude Team and Enterprise, an owner enters one key for everyone. That would share the owner's library with the whole team, so use a separate account for it.

## How it works

- **MCP server:** `app/api/mcp/route.ts`, stateless, with two read-only tools: `search_prompts` and `get_prompt`.
- **Extension API:** `GET /api/library?q=`, `GET /api/library/<id>`, and `POST /api/library/<id>` to count a use.
- **Access:** these routes have no session, so `proxy.ts` skips them and `lib/api/tokens.ts` checks the token. Database functions (migration 0025) then return only what that user can read. Pack prompts use the same rule as the website.
- **Tokens:** 256 random bits, stored as a SHA-256 hash. Up to 10 per user, none for the demo account. Revoking deletes the token, so the next request fails.
- **Rate limit:** 60 requests a minute per user, across all their tokens. Over that, the answer is 429 with `Retry-After`.
- **Cost:** no AI calls. Search matches words; it doesn't use embeddings.

## Chrome extension

Try it: open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and pick the `extension` folder. It talks to the live site, so the site must have these routes deployed.

`npm run package-extension` makes the zip for the Chrome Web Store. The listing text, privacy answers and images are in `extension/store/`. Nothing has been submitted.

It can't insert into Chrome's own pages, the Web Store, PDFs or text boxes inside another site's frame. Copy always works.
