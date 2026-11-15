---
name: AI readiness checks
description: Verify actual text generation before declaring the support assistant ready.
---

A valid provider key and successful model listing do not prove the chosen model can generate replies. Verify a real request using the support prompt and structured-response format before claiming live AI works.

**Why:** The provider advertised models that returned service-unavailable, timeout, or not-found errors. Another advertised free-tier model could actually generate replies.

**How to apply:** Use synthetic, non-sensitive questions to check a normal reply and an owner-handoff decision. Validate brevity and parsed output without posting messages or role pings to Discord. Do not log raw SDK errors, which can contain credentials or customer text.
