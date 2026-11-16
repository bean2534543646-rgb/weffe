---
name: Bot memory limits
description: Validate total memory, not just JavaScript heap, before promising low-memory hosting compatibility.
---

Check total resident memory across dependency loading, Discord/TLS startup, and real provider requests before labeling a bot export compatible with a hosting limit.

**Why:** A stripped-down build with a small JavaScript heap still exceeded the user's hard 100 MB limit. Native allocations, networking, code, and buffers consume memory outside that heap; an import-only check understated usage.

**How to apply:** Keep experimental profiles separate from supported exports. Do not lower a host's declared RAM value and call that an optimization. Allow operating headroom for actual ticket activity and transcripts, and report insufficient memory honestly rather than distributing a known-incompatible package.
