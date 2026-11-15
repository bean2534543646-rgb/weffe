---
name: Bot identity confirmation
description: Avoid inferring different Discord bots from their display names when troubleshooting hosting.
---

The main bot may have “helper” in its display name. Do not infer that it is a different bot from that name alone.

**Why:** The user confirmed the main bot's public ID matched the account previously misidentified as a separate helper. Assuming otherwise caused unnecessary credential requests.

**How to apply:** Compare the public bot ID confirmed by the user with Discord's authenticated identity. Once they match, investigate server membership and configuration rather than requesting another token because of the display name.
