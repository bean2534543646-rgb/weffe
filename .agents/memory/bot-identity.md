---
name: Main bot versus helper
description: Distinguish the user's main Discord bot from the separate helper when handling hosting and credentials.
---

The user distinguishes the main bot from a separate helper bot. Hosting the helper is not a substitute for hosting the main bot.

**Why:** The user explicitly corrected repeated helper-bot troubleshooting when they wanted the main bot hosted.

**How to apply:** Verify the bot identity through Discord before treating a replaced token as the intended main bot. If identities differ, obtain the intended bot's credentials through the secure secrets form; never request tokens in chat.
