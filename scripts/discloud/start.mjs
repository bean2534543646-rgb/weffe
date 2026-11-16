import { existsSync } from "node:fs";

// Load the private settings uploaded with the bot; no website variables needed.
// Host-provided variables, if present, take precedence.
if (existsSync("BOT-SETTINGS.env")) {
  const existing = { ...process.env };
  process.loadEnvFile("BOT-SETTINGS.env");
  Object.assign(process.env, existing);
}
process.env.NODE_ENV = "production";
process.env.PORT ||= "8080";

const missing = ["DISCORD_BOT_TOKEN", "DATABASE_URL"].filter((key) =>
  !process.env[key] || process.env[key].startsWith("PASTE_"));
if (missing.length) {
  console.error(`Fill ${missing.join(" and ")} in BOT-SETTINGS.env, then upload the ZIP again.`);
  process.exit(1);
}

await import("./dist/index.mjs");
