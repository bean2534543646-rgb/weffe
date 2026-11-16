# Shock Market Discord Bot

A Discord bot for Shock Market: welcome images, owner commands, private guided tickets, deal posts, and saved closing transcripts. See README.md for Discord setup and full behavior.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required secrets: `DATABASE_URL` (managed PostgreSQL), `DISCORD_BOT_TOKEN` (Discord bot application token, not an OAuth user token).

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- Bot logic and source-of-truth channel/role config: `artifacts/api-server/src/bot/`.
- Durable bot data: `lib/db/src/schema/shock.ts`.
- Welcome background: `artifacts/api-server/assets/welcome-background.png`.
- `/api/bot/status` reports gateway readiness without exposing private tickets.

## Architecture decisions

- This is a Discord bot, not a separate web dashboard; the minimal public status page exists to support publishing and only displays gateway readiness.
- The user wants closed ticket channels deleted. Save the transcript and successfully deliver it to a separate private staff log before deletion; keep the channel if archiving fails.
- Transcript log destination was not provided: owners configure it with `/ticketsettings`.
- Server Boost duration selection belongs to Server Boost, despite the original request briefly saying “nitro” in that sentence.

## Product

Owner-only avatar/banner updates, formatted speech, vouch templates, approved-deal proof, terms and ticket panels; guided Nitro/deco/exchange/boost/support/other/giveaway tickets; staff claims, inactivity messages, and private transcripts.

## User preferences

Welcome messages must ping the joining member only; leave messages and deal posts must not ping customers. When a new ticket opens, intentionally ping its creator and the configured staff role, but nobody else. AI assistance belongs only in Other and Problem Report tickets and must ping the owner role when an owner is needed. Preserve `/say` formatting: always use a multiline editor because inline slash options can flatten pasted newlines; send its submitted Markdown unchanged. Use supplied Shock Market branding, not S2L or seasonal branding.

The user wants free-tier AI, not paid OpenAI/Replit credits, and short, easy-to-understand replies. Use direct Gemini Developer API with a free-tier key, no paid-provider fallback, and concise replies capped at 50 words / 320 characters.

For AI assistance, the ticket creator is the customer even if they have owner/staff access. Their own messages must not trigger staff takeover; another team member replying or claiming still pauses AI. Existing owner handoffs stay paused.

Tickets use green/yellow/red emoji-product-client names. The user confirmed: yellow after 15 minutes of human inactivity, red 5 minutes later, auto-close 5 minutes after red. Yellow pings only owners and the client; human activity resets green, AI messages do not. Auto-close must preserve archive safeguards and send the requested apology DM only after deletion succeeds.

The user additionally requires that once an owner and the client have both spoken, that ticket never turns yellow/red or auto-closes: it stays green. Staff/owner `$hold` makes a ticket white and prevents automatic closure; later activity must not remove the hold. Both exemptions persist across restarts; manual closure is still available.

## Gotchas

- Discord's user OAuth connector cannot log in a gateway bot. A bot token and privileged Server Members / Message Content intents are required.
- Run only one gateway process per bot token.
- With the Reserved VM deployment running, development BOT_GATEWAY_ENABLED=false keeps the workspace API in standby. Do not re-enable its gateway or start an exported copy with the same token while production is connected; this duplicates welcomes and makes ticket interactions conflict. Production remains enabled unless explicitly disabled in its own environment.
- The Railway export remains available (Serverless off, one replica, restart policy enabled). For Replit hosting only, use Reserved VM, not Autoscale: the Discord gateway needs a continuous connection.
- The user switched to Discloud and explicitly wants to enter credentials in a file rather than website variables. The Discloud ZIP provides private BOT-SETTINGS.env placeholders loaded at startup; never embed real credentials in exported downloads.
- The user's Discloud plan has a 100 MB RAM limit. The experimental lightweight build is NOT a supported 100 MB export: even without the web server, image processor, logging workers or Google SDK, a startup/provider smoke check exceeded the limit. Do not merely lower RAM in discloud.config or label this build compatible without new total-memory evidence.
- `node scripts/export-discloud.mjs railway` creates the Railway download with private token placeholders, a health watchdog, and fatal-error logging. Credentials must not be embedded in downloads.
- The welcome asset resolves relative to the bundled server, independent of the production working directory.
- No Discord actions have been verified live without a configured bot token.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
