import { execFileSync } from "node:child_process";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const host = process.argv[2] ?? "discloud";
if (!["discloud", "railway"].includes(host)) throw new Error("Choose discloud or railway");
const output = path.join(root, "generated-artifacts");
const staging = path.join(output, `shock-market-${host}`);
await mkdir(output, { recursive: true });
await rm(staging, { recursive: true, force: true });
await mkdir(path.join(staging, "dist"), { recursive: true });

execFileSync("pnpm", ["--filter", "@workspace/api-server", "run", "build"], {
  cwd: root, stdio: "inherit",
});
// Use an explicit allowlist. Never copy .env, process.env, records, or node_modules.
for (const name of await readdir(path.join(root, "artifacts/api-server/dist"))) {
  if (name.endsWith(".mjs")) {
    await cp(path.join(root, "artifacts/api-server/dist", name), path.join(staging, "dist", name));
  }
}
await cp(path.join(root, "artifacts/api-server/assets"), path.join(staging, "assets"), { recursive: true });
for (const name of await readdir(path.join(root, "scripts", host))) {
  if (name.endsWith(".test.mjs")) continue;
  await cp(path.join(root, "scripts", host, name), path.join(staging, name));
}
await cp(path.join(root, "scripts", host, "BOT-SETTINGS.env.example"),
  path.join(staging, "BOT-SETTINGS.env"));
if (host === "discloud") {
  await cp(path.join(root, "scripts/railway/upgrade-inactivity.sql"),
    path.join(staging, "upgrade-inactivity.sql"));
}

const sharpPackage = JSON.parse(await readFile(path.join(root, "artifacts/api-server/node_modules/sharp/package.json"), "utf8"));
const geminiPackage = JSON.parse(await readFile(path.join(root, "artifacts/api-server/node_modules/@google/genai/package.json"), "utf8"));
await writeFile(path.join(staging, "package.json"), JSON.stringify({
  name: "shock-market-discord-bot",
  version: "1.0.0",
  private: true,
  type: "module",
  engines: { node: "24.x" },
  scripts: { start: "node start.mjs" },
  dependencies: { sharp: sharpPackage.version, "@google/genai": geminiPackage.version },
}, null, 2) + "\n");
if (host === "discloud") {
  await writeFile(path.join(staging, "discloud.config"),
    "NAME=Shock Market\nTYPE=bot\nMAIN=start.mjs\nSTART=npm run start\nRAM=512\nVERSION=latest\n");
}
// Pure schema export, not a database query or migration.
const sql = execFileSync("pnpm", [
  "--filter", "@workspace/db", "exec", "drizzle-kit", "export",
  "--dialect", "postgresql", "--schema", "./src/schema/shock.ts",
], { cwd: root, encoding: "utf8" });
if (!sql.trimStart().startsWith("CREATE TABLE")) throw new Error("Unexpected schema export output");
await writeFile(path.join(staging, "schema.sql"), sql);

const zip = path.join(output, `shock-market-${host}.zip`);
await rm(zip, { force: true });
execFileSync("zip", ["-qr", zip, "."], { cwd: staging });
console.log(`Created generated-artifacts/shock-market-${host}.zip (no secrets or database records).`);
