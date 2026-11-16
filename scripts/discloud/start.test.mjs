import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

test("Discloud loads private file settings without website variables", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "shock-discloud-"));
  try {
    await mkdir(path.join(dir, "dist"));
    await writeFile(path.join(dir, "start.mjs"), await readFile(new URL("./start.mjs", import.meta.url)));
    await writeFile(path.join(dir, "BOT-SETTINGS.env"),
      "DISCORD_BOT_TOKEN=synthetic-bot\nDATABASE_URL=synthetic-db\nGEMINI_API_KEY=synthetic-ai\nAI_ASSISTANCE_ENABLED=true\n");
    await writeFile(path.join(dir, "dist/index.mjs"),
      `if(process.env.DISCORD_BOT_TOKEN!=="synthetic-bot"||process.env.GEMINI_API_KEY!=="synthetic-ai"||process.env.DATABASE_URL!=="synthetic-db")process.exit(2);`);
    const env = { PATH: process.env.PATH };
    const loaded = spawnSync(process.execPath, ["start.mjs"], { cwd: dir, env, encoding: "utf8" });
    assert.equal(loaded.status, 0, loaded.stderr);
    await writeFile(path.join(dir, "BOT-SETTINGS.env"), "DISCORD_BOT_TOKEN=PASTE_YOUR_BOT_TOKEN_HERE\n");
    const missing = spawnSync(process.execPath, ["start.mjs"], { cwd: dir, env, encoding: "utf8" });
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /BOT-SETTINGS.env/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
