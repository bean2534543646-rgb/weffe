import { existsSync } from "node:fs";
import { installCrashGuards, startWatchdog } from "./runtime.mjs";

// For private local use. Railway Variables take precedence over .env.
if (existsSync(".env")) {
  const existing = { ...process.env };
  process.loadEnvFile(".env");
  Object.assign(process.env, existing);
}
process.env.NODE_ENV = "production";
process.env.PORT ||= "8080";

const missing = ["DISCORD_BOT_TOKEN", "DATABASE_URL"].filter((key) =>
  !process.env[key] || process.env[key].startsWith("PASTE_"));
if (missing.length) {
  console.error(`Set ${missing.join(" and ")} privately in Railway > service > Variables.`);
  process.exit(1);
}
const fail = installCrashGuards();
process.on("warning", warning => {
  // Avoid exposing potentially sensitive raw warning text.
  console.warn(JSON.stringify({ level: "warn", event: "node_runtime_warning", name: warning.name }));
});
try {
  await import("./dist/index.mjs");
  startWatchdog(fail);
} catch {
  await fail("startup_failed");
}
