import { startBot, stopBot, botStatus } from "../bot";
import { pool } from "@workspace/db";

// This export has no Express server, logging workers, Sharp or Google SDK.
if (process.env.BOT_MEMORY_CHECK === "true") {
  console.log(JSON.stringify({ event: "loaded_memory", rssMiB: process.memoryUsage().rss / 1048576 }));
  await pool.end();
} else {
  for (const signal of ["SIGTERM", "SIGINT"]) {
    process.once(signal, () => { void stopBot().then(() => pool.end()).finally(() => process.exit(0)); });
  }
  const fatal = () => {
    console.error("Fatal bot error. Check Discloud logs and restart the bot.");
    process.exit(1);
  };
  process.once("uncaughtException", fatal);
  process.once("unhandledRejection", fatal);
  await startBot();
  const startup = setTimeout(() => {
    if (botStatus.state !== "online") {
      console.error("Bot did not finish startup. Check token, intents, database and permissions.");
      process.exit(1);
    }
  }, 90_000);
  startup.unref();
}
