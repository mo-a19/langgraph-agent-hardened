# LangGraph Agent (hardened)

A private AI agent for one owner. It chats, uses tools from MCP servers, asks
before a tool runs, reads files, and remembers every conversation.

**Stack:** Next.js 16, React 19, TypeScript, LangGraph.js, PostgreSQL, Prisma,
MCP. Works with OpenAI, Google and Anthropic models.

## What was fixed

| Problem                                                                                                          | Now                                                                                                        |
| ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| No sign-in, although the API can start programs on the server and shows files and chats                          | One password protects every page and API route, new ones included; without a password the app stays closed |
| Another website could use the open app in your browser to change things                                          | Requests from other websites are refused                                                                   |
| With OpenAI and Anthropic models the "Allow or deny this tool?" question did not appear                          | It appears for every provider                                                                              |
| The question was also invisible when tool messages were hidden, so the chat hung                                 | A waiting question is always shown                                                                         |
| Tool results appeared only after a reload                                                                        | They appear as they arrive                                                                                 |
| Every message was put in the web address (length limits, server logs), and a lost connection could send it twice | Messages are sent once, in the request body                                                                |
| Deleting a chat removed its title but kept all messages in the database                                          | The messages are deleted too                                                                               |
| If the database failed, a chat looked empty                                                                      | An error is shown                                                                                          |
| Chat did not start without file storage                                                                          | Only uploads need storage                                                                                  |
| `DB_SSLMODE` broke an address that already had options                                                           | It is added correctly                                                                                      |
| Wrong input was saved or gave error 500                                                                          | It is checked, with a clear 400, 404 or 409                                                                |
| No tests                                                                                                         | 33 tests, and checks on every push                                                                         |

## Run it

You need Node 20.9 or newer, pnpm, and an API key from OpenAI, Google or
Anthropic.

```sh
pnpm install
cp .env.example .env    # set APP_PASSWORD and one API key
pnpm prisma:generate
```

With Docker (database and file storage):

```sh
docker compose up -d
pnpm prisma:deploy
pnpm dev                # http://localhost:3000
```

Without Docker (no uploads): run `pnpm db:local`, put the `DATABASE_URL` it
prints in `.env`, and start `pnpm dev` in a second terminal.

To update an existing database use `pnpm prisma:deploy`. Do not use
`prisma:migrate`: it offers a reset that deletes every conversation.

## Checks

`pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`, `pnpm build`

The tests use a real PostgreSQL in memory and a stand-in for the AI model.

## Limits

- One owner, one password. There are no separate users.
- The limit of 10 wrong passwords in 15 minutes is counted per server process.
- Not run: real AI models, uploads to real storage, OAuth of MCP servers.
- Access keys of MCP servers are stored as plain text in your database.

More: [usage](docs/USAGE.md), [architecture](docs/ARCHITECTURE.md),
[OAuth](docs/OAUTH.md), [API](docs/API.md), [tracing](docs/OBSERVABILITY.md).

## License

MIT, see [LICENSE](LICENSE). Based on
[fullstack-langgraph-nextjs-agent](https://github.com/agentailor/fullstack-langgraph-nextjs-agent).
