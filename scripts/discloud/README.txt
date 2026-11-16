SHOCK MARKET — DISCLOUD PACKAGE

This ZIP contains the compiled current bot and welcome background.
No bot token, database password, customer records, or transcripts are included.

1. Upload shock-market-discloud.zip to Discloud as a Node.js bot.
   discloud.config must remain at the ZIP root.
   It requests 512 MB RAM; your plan must have that capacity.
   The host installs Sharp (including its Linux native binaries) from package.json.

2. BEFORE uploading, extract this ZIP and open BOT-SETTINGS.env.
   Replace the PASTE_ placeholders with your real settings:
   DISCORD_BOT_TOKEN = your Discord bot token
   GEMINI_API_KEY = your Google AI Studio free-tier key (for AI assistance)
   DATABASE_URL = your externally reachable PostgreSQL connection URL
   Leave AI_ASSISTANCE_ENABLED=true.
   Save the file, ZIP the contents again with discloud.config at the root,
   and upload the ZIP to Discloud. No website variable entry is required.
   BOT-SETTINGS.env must be INCLUDED in your private upload even though it is
   ignored by Git. Never publish the filled ZIP, commit it, or send it in chat.
   Existing host environment variables override this file if already configured.

3. DATABASE SETUP:
   This bot requires PostgreSQL; it does not store tickets in local JSON files.
   If reusing your current database, keep all its data and DO NOT run schema.sql.
   Run upgrade-inactivity.sql on an older existing bot database before starting;
   it only adds missing ticket lifecycle fields and does not delete records.
   Confirm that database permits connections from Discloud.
   If using a NEW, EMPTY PostgreSQL database, run schema.sql once in that
   database provider's SQL editor before starting the bot.
   schema.sql only creates tables and indexes; it does not copy existing data.
   A new database will not know about your old welcome records, tickets, or
   transcript-log setting. Keep the current database to retain those records.

4. Keep Server Members Intent and Message Content Intent enabled in the
   Discord Developer Portal. Keep the bot's existing server permissions.

5. When you are ready to switch, stop the Replit bot (including any published
   instance) before starting Discloud. Run only one copy with this token.
   This download does not stop, move, or deploy the running Replit bot.

6. Check Discloud logs for "Shock Market bot connected" and command registration.
   Use /ticketsettings to configure a permanent private transcript channel if
   using a new database. Closing tickets needs successful transcript delivery
   before the ticket channel can be deleted.

Discloud configuration docs:
https://docs.discloud.com/en/configurations/discloud.config
Environment variables:
https://docs.discloud.com/en/how-to-host-using/dashboard/environment-variables

No hosting on Discloud has been performed or tested by generating this ZIP.

AI SUPPORT
Includes the current Gemini AI and owner-command fixes.
Test in a NEW unclaimed Other or Problem Report ticket. The ticket creator can
test even with owner/staff access. Another staff member replying or claiming,
or an owner handoff, pauses AI. Old handoffs stay paused across restarts.
Replies stay short. Gemini free-tier quotas apply; new tickets do not reset them.
