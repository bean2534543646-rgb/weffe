import app from "./app";
import { logger } from "./lib/logger";
import { startBot, stopBot } from "./bot";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
  void startBot().catch(() => logger.error("Bot startup failed. Check the database schema and configuration."));
});

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, () => { void stopBot().finally(() => process.exit(0)); });
}
