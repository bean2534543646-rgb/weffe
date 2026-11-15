// Credentials belong in Discloud's Application > Variables, not this file.
process.env.NODE_ENV = "production";
process.env.PORT ||= "8080";

const missing = ["DISCORD_BOT_TOKEN", "DATABASE_URL"].filter((key) => !process.env[key]);
if (missing.length) {
  console.error(`Set ${missing.join(" and ")} in Discloud Application > Variables, then rebuild.`);
  process.exit(1);
}

await import("./dist/index.mjs");
