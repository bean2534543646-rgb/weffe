SHOCK MARKET — RAILWAY PACKAGE

Read START-HERE.txt first. The visible BOT-SETTINGS.env file has clearly labeled
token, Gemini key and database placeholders for private direct deployments.
Railway Variables are recommended and override files. Never commit filled secrets.

TOKEN / DATABASE SETTINGS
Recommended: Railway > bot service > Variables:
  DISCORD_BOT_TOKEN = paste your bot token here
  DATABASE_URL = your PostgreSQL connection URL
  BOT_LOG_CHANNEL_ID = optional private Discord text-channel ID for crash alerts
  AI_ASSISTANCE_ENABLED = true
  GEMINI_API_KEY = your free-tier Google AI Studio API key

Do not paste credentials in source code, GitHub, or chat.
.env.example contains clearly marked placeholders.
For private local use, copy .env.example to .env and fill it in.
.env is ignored by Git. Railway Variables override .env.
No real token or database data is included in this download.

DEPLOY
1. Extract this ZIP. Put its contents at the root of a private GitHub repository,
   then connect that repository to a Railway service, or deploy the extracted
   folder with Railway CLI (railway up).
2. Railway detects package.json and installs dependencies. Start command:
   npm start
   Node 24 is specified in package.json. Sharp installs native binaries on Railway.
3. Add the variables above. If adding Railway PostgreSQL, reference that database
   service's DATABASE_URL from the bot service's Variables.
4. If reusing an existing database, DO NOT run schema.sql.
   Run upgrade-inactivity.sql once on that existing bot database BEFORE deploying
   this version, even if you ran an older copy previously. It only adds missing
   inactivity/conversation tracking fields; no data is deleted.
   For a NEW EMPTY PostgreSQL database ONLY, run schema.sql once in its SQL editor.
   This creates tables; it does not migrate your old records or transcripts.
5. Service > Settings:
   - Serverless: OFF. Redeploy after changing it.
   - Restart Policy: Always if your paid plan supports it.
     Free/trial: On Failure, maximum 10 restarts.
   - Replicas: 1.
   - Optional deployment healthcheck: /api/healthz
   - Turn off overlapping deploys where possible; only one copy should use
     this bot token. Stop the old bot before switching hosts.
6. Deploy and check logs for the bot connected/commands registered message.
   Keep Discord Server Members and Message Content intents enabled.
   For a new DB, configure the permanent private transcript log with /ticketsettings.

RELIABILITY
- Discord.js already sends Gateway heartbeats and attempts reconnection.
- Every minute the runtime checks the actual local bot status. This is a health
  watchdog, not a fake self-ping used to evade hosting sleep or billing.
- After five continuous minutes without healthy Discord readiness, it logs the
  problem and exits with code 1. Railway's configured policy restarts the service.
- Uncaught exceptions, unhandled promise rejections and startup failures produce
  a fatal Railway log, attempt an optional Discord alert, then exit with code 1.
- For Discord alerts, set BOT_LOG_CHANNEL_ID and grant the bot View Channel and
  Send Messages there. Alerts never ping anyone and omit sensitive error data.
- SIGTERM/SIGINT are treated as intentional shutdowns, not crashes.
- No program can predict every crash. Out-of-memory kills, power loss, blocked
  event loops, platform outages, exhausted credits, or manual stops may prevent
  a final log/alert or automatic restart. Use Railway monitoring for these.
- A sleeping/stopped process cannot ping or restart itself. Keep Serverless OFF
  for reliable Discord events. Always-on running consumes Railway resources.
- If errors recur, fix credentials, permissions, schema, or resources; do not
  rely on endless restarts to repair configuration.

This package has not been deployed to Railway by the assistant.
Current hosting docs:
https://docs.railway.com/guides/restart-policy
https://docs.railway.com/reference/app-sleeping

AI SUPPORT
The AI uses the direct Gemini Developer API (gemini-3.5-flash-lite), not OpenAI or
Replit credits. Get a free-tier key: https://aistudio.google.com/api-keys
Keep the Google project on its free tier; free models have usage quotas.
If the key belongs to a paid project, that project's billing still applies.
There is no automatic paid fallback. Railway hosting costs are separate.
The AI responds only in Other and Problem Report tickets. Recent customer text
and initial details are sent to Google; staff messages and attachments are not.
Google may use free-tier content to improve its products.
Replies use simple words, aim for 1-2 sentences, and have a hard cap of 50 words
and 320 characters. A valid key enables AI unless AI_ASSISTANCE_ENABLED=false.
The ticket introduction discloses this. Never send passwords, tokens, or recovery
phrases. Common secrets are redacted best-effort, not guaranteed.
Say "owner" for a human. Refunds/disputes, uncertainty, API failures, missing AI
configuration and usage limits notify the owner role once and pause AI replies.
Staff replying or claiming also pauses AI. Owner handoffs survive restarts.
The creator can talk to AI in their own ticket even when they are staff/owner.
Test in a NEW unclaimed Other or Problem Report ticket; old handoffs stay paused.
Make the owner role mentionable or grant the bot permission to mention all roles
so owner-role alerts actually notify members. Routine AI messages never ping.
No AI tools can approve refunds, change orders, or close tickets.
AI itself needs no schema upgrade. This version's inactivity lifecycle DOES:
run upgrade-inactivity.sql once on an older existing bot database before deploying.

TICKET INACTIVITY
- New names: green emoji-product-client.
- Once an owner and client each send a message, the ticket stays green permanently
  with no inactivity warnings or automatic closure. Bots and typing don't count.
- Staff/owners can use $hold in an open ticket: white emoji, no automatic closure.
  Messages and restarts preserve the hold. Manual closure still works.
- Existing ticket history is checked before timers start, so older answered
  conversations are protected too. A failed history check prevents auto-deletion.
- Only tickets without those protections follow the timers below.
- At 15 minutes without human messages/typing: yellow and owner/customer ping.
- 5 minutes after yellow: red and a five-minute closure warning.
- 5 minutes after red: archive safely, delete, then DM the requested apology
  and transcript. A missing/private-log error keeps the ticket and alerts owners.
- Messages, typing and claiming reset ordinary tickets to green; held tickets
  remain white and answered ones remain green. AI never resets the timer.
- Warnings are checked once a minute; restarts never skip a warning countdown.
- If safe auto-close fails, automatic retries pause until human activity or
  manual closure. Discord rate limits may delay channel renames.
