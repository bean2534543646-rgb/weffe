// Fixed messages only: never log an exception's raw request, token, or DB URL.
export async function notifyFailure(reason) {
  console.error(JSON.stringify({
    level: "fatal", time: new Date().toISOString(), event: reason,
    message: "Shock Market is stopping. Railway's restart policy must restart this service.",
  }));
  const channel = process.env.BOT_LOG_CHANNEL_ID;
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!channel || !/^\d{17,20}$/.test(channel) || !token) return;
  try {
    const response = await fetch(`https://discord.com/api/v10/channels/${channel}/messages`, {
      method: "POST",
      headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        content: `Shock Market runtime alert: ${reason}. The bot is going offline; Railway will attempt a restart according to its configured policy.`,
        allowed_mentions: { parse: [] },
      }),
      signal: AbortSignal.timeout(3_000),
    });
    if (!response.ok) console.error(`Crash alert could not be delivered (HTTP ${response.status}).`);
  } catch {
    console.error("Crash alert could not be delivered. See Railway logs.");
  }
}

export function installCrashGuards() {
  let stopping = false;
  async function fail(reason) {
    if (stopping) return;
    stopping = true;
    // A broken Discord connection must never block termination.
    setTimeout(() => process.exit(1), 4_000).unref();
    try { await notifyFailure(reason); }
    finally { process.exit(1); }
  }
  process.on("uncaughtException", () => { void fail("uncaught_exception"); });
  process.on("unhandledRejection", () => { void fail("unhandled_rejection"); });
  // The app handles intentional deployment shutdowns; do not treat these as crashes.
  process.on("SIGTERM", () => { stopping = true; });
  process.on("SIGINT", () => { stopping = true; });
  return fail;
}

export function needsRestart(lastHealthy, now) {
  return now - lastHealthy >= 5 * 60_000;
}

export function startWatchdog(fail) {
  let lastHealthy = Date.now();
  let checking = false;
  const timer = setInterval(async () => {
    if (checking) return;
    checking = true;
    try {
      const response = await fetch(`http://127.0.0.1:${process.env.PORT}/api/bot/status`, {
        signal: AbortSignal.timeout(10_000),
      });
      if (response.ok && (await response.json()).state === "online") lastHealthy = Date.now();
      if (needsRestart(lastHealthy, Date.now())) await fail("discord_unhealthy_for_five_minutes");
    } catch {
      if (needsRestart(lastHealthy, Date.now())) await fail("health_endpoint_unreachable_for_five_minutes");
    } finally { checking = false; }
  }, 60_000);
  timer.unref();
  return timer;
}
