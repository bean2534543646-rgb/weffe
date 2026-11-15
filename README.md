# Shock Market Discord Bot

A Discord bot for the Shock Market server. This is a working bot implementation, not a web dashboard or a Discord mockup. It runs alongside the existing health-check server.

## Railway download

Run `node scripts/export-discloud.mjs railway` to create `generated-artifacts/shock-market-railway.zip`.
It includes the compiled bot, welcome background, `.env.example` token placeholders, database schema for a new empty PostgreSQL database, and Railway setup instructions.
Put the token in Railway's private service Variables, not in source control. Keep Serverless off, use one replica, and enable Railway's restart policy.
The Railway launcher logs fatal failures, optionally sends a no-ping alert to `BOT_LOG_CHANNEL_ID`, and exits nonzero so Railway can restart it.
Its one-minute local readiness check requests a restart after five unhealthy minutes; it is not a way to bypass hosting sleep or billing.
Sudden kills and infrastructure failures may prevent a final alert. The download neither deploys the service nor changes Railway's settings automatically.

## Connect the bot

1. Create or open your bot application at https://discord.com/developers/applications.
2. On its **Bot** page, enable the **Server Members Intent** and **Message Content Intent**. The bot also uses the standard guild, messages, and typing intents.
3. Add its **bot token** to this project's **Secrets** as `DISCORD_BOT_TOKEN`. Never paste the token into a message or a source file. The connected Discord user-account integration cannot replace this bot token.
4. In the application's installation / OAuth2 URL generator, select **bot** and **applications.commands**. Install the bot in server `1546266739057234002`.
5. Grant **View Channels**, **Send Messages**, **Read Message History**, **Embed Links**, **Attach Files**, **Manage Channels**, and **Manage Roles / Manage Permissions**. These are needed to create private tickets, pause customer posting during export, and delete archived ticket channels. Place the bot's role above the owner and staff roles it grants channel access to. Do not grant Administrator.
6. Make staff role `1546617374202007696` mentionable, or grant the bot **Mention Everyone** so it can notify that role. The code restricts allowed mentions to this single role only when opening a ticket; it never uses `@everyone`.
7. Give the bot access to the welcome, terms, deal, ticket-panel, and ticket-category channels below. The category IDs must point to **categories**, not text channels.
8. Run or restart **API Server**. Slash commands register automatically in Shock Market after a successful login. Only run **one** copy of this bot with this token.
9. As an owner, run `/ticketsettings transcripts:` and choose a **permanent private staff-only text channel** for transcripts, not a ticket channel. This is required before closing can delete a ticket. No transcript-log ID was supplied, so this is not guessed.
10. Run `$tospanel` to post the terms in the configured terms channel. Run `$ticketpanel` in the channel where customers should open tickets. Slash-command versions `/tospanel` and `/ticketpanel` are also included.

The bot must remain running and connected to Discord to respond. A health-check response does not mean the Discord gateway is online. `/api/bot/status` reports `needs_token`, `online`, or a setup/login/reconnection state, without exposing ticket or customer data.

## Commands

The server owner or members with owner role `1546617510936445008` can use:

| Command | What it does |
|---|---|
| `/changepfp image:` | Changes the bot's own avatar, not the server icon or a member's picture. |
| `/changerbanner image:` | Changes the bot's own banner. Spelling follows the requested command. |
| `$changepfp` + attached image | Changes the bot's own avatar. Attach the image to the same message as the command. |
| `$changebanner` + attached image | Changes the bot's own banner. Attach the image to the same message as the command. |
| `/vouchformat user: product: price: payment:` | Generates the copyable vouch message in the current channel. Seller choices are limited to `1532181198770536480` and `656661991397785612`. Choice labels show names when available, but the generated text uses the selected seller's stable `<@ID>` reference. The bot's template does not ping anyone. |
| `/deal-approved buyer: product: payment: payment-info: amount: image: [seller:]` | Posts a green Deal Approved embed in the configured deal channel. Seller defaults to the command user. An image is required. |
| `/say [text:]` | Always opens a multiline editor. Paste raw Markdown there to preserve line breaks, blank lines, headings and spacing. Optional text pre-fills the draft for review; inline slash inputs can flatten pasted newlines. Sends the submitted text unchanged, with mentions suppressed. |
| `$tospanel` or `/tospanel` | Posts the supplied terms and additional purchase warning in the configured terms channel. Splits at paragraph boundaries to fit Discord's limit. |
| `$ticketpanel` or `/ticketpanel` | Posts the dark-blue Shock Market category panel in the current channel. |
| `/ticketsettings transcripts:` | Sets the private transcript-log channel. |

`/transcript` is available **inside an existing ticket** to that customer and to staff. It returns the available live history for an open ticket. After a ticket is closed and deleted, its transcript file is in the private staff log and, if their DMs were open, the customer's DMs. Earlier closed channels retained by the previous behavior can still return their saved transcript.

Discord rate-limits avatar/banner changes. Images must be uploaded directly to Discord, under 8 MB, and PNG, JPEG, WebP, GIF, or AVIF. Images are validated and converted to PNG; avatar/banner GIFs become static. Avatar and banner changes affect the bot globally wherever it is installed.

## Welcome messages

- Channel: `1546606838718398514`.
- Says “Welcome to Shock Market!” followed by the username, then the ordinal member number.
- Uses the supplied blue Shock Market background, blurred, with the member's avatar on the left and username beside it.
- Starts the join counter from the server's current member count, then adds one per new join, including rejoins. Departures do not reuse a previously assigned ordinal. The counter and original message references are stored in PostgreSQL.
- When a member leaves, replies to their most recent welcome with their **saved username**, not their raw ID. If that welcome was deleted, posts the departure message separately. Members who joined before the bot was installed have no original welcome to reply to.
- Welcome messages ping only the member who joined. Leave messages still use the saved username and never ping.
- Events while the bot is offline cannot be recovered from Discord's Gateway.

## Ticket flows

| Category | Flow | Parent category |
|---|---|---|
| Nitro | Full warranty / No warranty → quantity 1–5 → Crypto | `1571409772362866770` |
| Decoration/Effect/Nameplate | Select one or more Decoration / Effect / Nameplate / Full Pack → name each selection → quantity 1–6 → Crypto | `1571410133261754368` |
| Exchange | Crypto you have → Continue button → crypto you want | `1571410209866387650` |
| Server Boost | Quantity 1–5 → 14x boosts for 1 month / 3 months → Crypto | `1571410277914644540` |
| Problem Report | Type the support details | `1571410400669466644` |
| Claim Giveaway | Immediately open a ticket | `1571410472866025612` |
| Other | Immediately open a ticket | `1571410517921243146` |
| Reset selection | Acknowledges reset; **never creates a ticket** | — |

The Continue button in Exchange is necessary because Discord cannot open a second modal directly from a modal submission. Forms are private, tied to their user, saved across restarts, and expire after 30 minutes. One active ticket per customer **per category** prevents duplicate tickets.

The ticket panel has no delivery option, seasonal messaging, happy-customer count, or S2L branding. Its footer is “Powered by Shock Team”. The originally named `S2L_Crypto` emoji is still resolved by name, as requested; it is not used as visible branding.

Ticket channels are private to the customer, staff, owners, and bot. Opening a ticket pings **its creator and staff role `1546617374202007696`**, but nobody else. The ticket header contains the chosen method, quantity, product, amount (“Discuss in ticket”), and additional answers. Problem Report tickets show details instead of payment fields. No top banner is added.

### AI support in Other and Problem Report

- Add a free-tier `GEMINI_API_KEY` privately to Railway Variables (from https://aistudio.google.com/api-keys). A valid key enables assistance by default; `AI_ASSISTANCE_ENABLED=false` explicitly disables it. The bot uses the direct Gemini Developer API with `gemini-3.5-flash-lite`, not Replit credits, and has no paid-provider fallback. Keep the Google project on its free tier; provider quotas apply and adding a key from a paid project does not make that project free.
- Replies use simple wording, aim for one or two sentences, and are capped at 50 words / 320 characters before posting.
- The introduction identifies AI and discloses that recent customer text and initial ticket details go to Google Gemini; free-tier content may improve Google's products. At most eight recent customer/AI messages are used; staff messages and attachments are excluded. Common secret formats are redacted on a best-effort basis. Do not send credentials.
- Answers explain known terms and general troubleshooting, not prices, stock, payment verification, refunds, deliveries, or staff decisions.
- Saying **owner** requests the owner role. Refund/dispute keywords, model uncertainty, API failures, missing configuration, and usage limits also hand off to owners.
- Owner alerts mention only role `1546617510936445008`; other AI responses ping nobody. That role must be mentionable, or the bot needs permission to mention all roles.
- Staff replies or claims pause the AI. Handoff state survives restarts in the existing ticket details; no schema changes are needed. No AI-generated actions can close a ticket or change an order.
- Requests are limited to three concurrent calls, ten per ticket per ten minutes, and sixty globally per ten minutes. Limits reset when the process restarts.
- This is text chat, not voice. Live AI replies require a valid Gemini key with available quota; missing/invalid credentials are never replaced with pretend AI responses.

- **Claim:** staff or owners only. First successful claim wins.
- **Close:** the ticket customer, staff, or owners can submit a closing reason. The form warns that closing deletes the channel.
- **Ticket names:** new tickets use `🟢-product-client`, for example `🟢-nitro-jane`. The product is the ticket category. Discord may delay rapid name changes due to its rename rate limits; warnings and closure state are tracked separately.
- **Answered conversations:** once a server owner/owner-role member and the ticket's client have each sent a message, the ticket stays green permanently: no yellow/red warnings or automatic closure. Either message order works. Typing, claims, bots, and an owner's replies to their own ticket do not count as two people speaking. Protection survives restarts. Existing open ticket history is checked before timers start; an incomplete history check prevents automatic deletion.
- **Hold:** staff/owners can send `$hold` inside an open ticket. Its name becomes `⚪-product-client`, with no inactivity warnings or automatic closure. Further messages, typing, claims, and restarts preserve the white hold. Manual Close still works.
- **Inactivity:** only unprotected tickets follow the timer: after 15 minutes without human messages/typing, the name becomes yellow and the bot posts “This ticket has been inactive!” mentioning only the owner role and customer. Five minutes after that warning, it turns red with a five-minute close warning. Five minutes after the red warning it attempts automatic closure (about 25 minutes total). Checked once a minute; each warning always gets its full countdown even after a restart/delay.
- **Activity reset:** customer/staff/owner messages or typing reset ordinary tickets to green; claiming also resets the timer. Answered conversations remain green and held tickets remain white. Bot/AI messages never reset the timer. Human activity during automatic archiving cancels deletion.
- **Automatic close:** uses the same private-log/transcript safeguards as manual close. On successful deletion, DMs the requested apology plus the transcript. Closed DMs do not stop an already archived deletion. If archiving/log permissions fail, the ticket stays open/red, owners are notified, and automatic attempts pause until new human activity or a manual Close.
- **Closing:** pauses customer posting, exports available message history, saves it in PostgreSQL, and sends an emoji-free closing summary and transcript file to the configured private staff log. Only after those succeed does it **delete the ticket channel**.
- Tries to DM the customer the summary and file too. Closed DMs do not block deletion because a staff-log copy has already been delivered. A missing, public, inaccessible, or failing staff log blocks deletion and keeps the ticket. If closing fails after pausing messages, the bot restores customer posting and leaves the Close button usable.
- Interrupted creation/closing is recovered on restart. Unfinished operations keep their channels and messages. A crash after recording closure but before deletion can leave an archived channel in place; it is not automatically deleted.

Railway upgrades from an older download must run the included **`upgrade-inactivity.sql`** once on their existing external bot database before deploying this version. It only adds inactivity-state columns; it does not delete records. New empty databases should use the updated `schema.sql` instead. Replit-managed production schema updates use Publish.

## Transcripts and privacy

HTML exports include available message text, authors and IDs, timestamps, edited indicators, replies, embeds, attachment links, stickers, and cached reaction counts. They escape user content and prohibit executable scripts. They do not download the attached files themselves. Discord attachment links can expire; save important proof separately.

Deleted messages are not recoverable. Reaction counts may be incomplete if they were not cached. Exports over 7 MB are gzip-compressed; extremely large transcripts may exceed Discord's upload limit, in which case closing stops, the transcript remains saved in the database, and the channel is retained.

Ticket transcripts are private customer data. Only put them in a staff-only log. There is no public ticket-content API. Discord server owners/administrators can still access private channels under Discord's permission model. This bot records crypto payment preferences only: it does **not** hold funds, perform exchanges, verify transfers, set prices, or fulfill products.

## Custom emojis

The bot resolves the supplied emoji names from this server's emoji list, or uses the supplied numeric emoji ID. Names containing `~1` are also checked without that suffix, since Discord may only expose the original emoji name. If an emoji isn't installed or isn't usable by this bot, menus still show the text label. No invented emoji IDs are used.

Names requested: `NITRO`, `decor_deshi~1`, `exchange`, `server_boost`, `other`, `report`, `giveaway`, `reset~1`, `yes`, `ADno`, `box_stock`, `card`, `S2L_Crypto`, `staffcard`, `SAD`, `c_happyflower`; amount icon ID `1503109495122034728`.

## Configuration

Source of truth: `artifacts/api-server/src/bot/config.ts`.

| Setting | ID |
|---|---|
| Server | `1546266739057234002` |
| Owner role | `1546617510936445008` |
| Staff role | `1546617374202007696` |
| Welcome channel | `1546606838718398514` |
| Vouch channel | `1546492106686599198` |
| Deal Approved channel | `1546492661429440562` |
| Terms channel | `1549230191836930132` |

The supplied welcome background is kept in `artifacts/api-server/assets/welcome-background.png`.

## Development

```sh
pnpm install
pnpm --filter @workspace/db run push
pnpm run typecheck
```

Use the configured **API Server** workflow to run the bot and API. The bot and database use the project's `DISCORD_BOT_TOKEN` and managed `DATABASE_URL` secrets. Run schema push against development only. Production requires the same schema to be applied through the deployment migration process.

Source modules are under `artifacts/api-server/src/bot/`; persistent tables are under `lib/db/src/schema/shock.ts`. Public endpoints: `/api/healthz` and `/api/bot/status`. No web admin interface is included or required.

## Always-on hosting

Publishing is configured for **Reserved VM**, not Autoscale, so the Discord gateway remains connected without incoming website traffic. Reserved VM has ongoing compute costs; review them in Publishing before confirming.

The small `shock-status` web artifact makes the project publishable and displays only public bot readiness. It does not expose ticket records or admin actions. The backend's production commands build and run the real Discord bot, not a preview.

Use **Publish** to activate hosting. The managed development-to-production schema changes are applied by the Publish flow; review those changes if prompted. Ensure `DISCORD_BOT_TOKEN` is included in production secrets. The production database is separate: choose the private staff transcript-log channel again with `/ticketsettings` after first publishing if that setting is not present.

Do not run the editor's bot and the published bot simultaneously. After the published bot is confirmed online, stop the editor's API Server workflow. Subsequent changes need to be published again to reach the hosted bot.
