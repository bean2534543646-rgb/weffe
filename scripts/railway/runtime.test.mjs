import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { needsRestart } from "./runtime.mjs";

test("watchdog permits reconnects and restarts after five unhealthy minutes", () => {
  assert.equal(needsRestart(1_000, 300_999), false);
  assert.equal(needsRestart(1_000, 301_000), true);
  assert.equal(needsRestart(300_000, 301_000), false);
});

for (const [code, expected] of [
  ['setTimeout(() => { throw new Error("PRIVATE_ERROR_TEXT"); }, 0)', "uncaught_exception"],
  ['Promise.reject(new Error("PRIVATE_ERROR_TEXT"))', "unhandled_rejection"],
]) {
  test(`${expected} logs safely and exits nonzero`, () => {
    const result = spawnSync(process.execPath, ["--input-type=module", "-e",
      `import { installCrashGuards } from ${JSON.stringify(new URL("./runtime.mjs", import.meta.url).href)};
       installCrashGuards(); ${code}`], {
      env: { ...process.env, BOT_LOG_CHANNEL_ID: "", DISCORD_BOT_TOKEN: "" },
      encoding: "utf8", timeout: 10_000,
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, new RegExp(expected));
    assert.doesNotMatch(result.stderr, /PRIVATE_ERROR_TEXT/);
  });
}
