import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const schemaPath = new URL("../../../lib/db/src/schema/shock.ts", import.meta.url).pathname;
const bundle = await build({
  entryPoints: [new URL("../src/bot/welcome-guard.ts", import.meta.url).pathname],
  bundle: true, write: false, platform: "node", format: "esm",
  plugins: [{ name: "mock-welcome-db", setup(b) {
    b.onResolve({ filter: /^@workspace\/db$/ }, () => ({ path: "db", namespace: "mock" }));
    b.onLoad({ filter: /.*/, namespace: "mock" }, () => ({
      loader: "js", resolveDir: process.cwd(), contents: `
        export {shockWelcomes} from ${JSON.stringify(schemaPath)};
        export const db={transaction:async callback=>{
          const state=globalThis.__welcomeGuard;
          let release; const before=state.lock;
          state.lock=new Promise(r=>{release=r});
          await before;
          const old=state.messageId;
          try{return await callback({
            execute:async()=>{state.locks++},
            select:()=>({from:()=>({where:async()=>state.messageId?[{messageId:state.messageId}]:[]})})
          })}catch(e){state.messageId=old;throw e}finally{release()}
        }};
      `,
    }));
  } }],
});
const { withWelcomeJoin, welcomeAlreadySent, welcomeNonce } = await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);
const snowflake = timestamp => ((BigInt(timestamp) - 1420070400000n) << 22n).toString();
const joined = Date.parse("2026-11-16T10:00:00Z");
function setup() {
  return globalThis.__welcomeGuard = { lock: Promise.resolve(), locks: 0, messageId: null };
}
test("repeated/concurrent events send one welcome and increment once", async () => {
  const state = setup();
  let sends = 0, increments = 0;
  const work = async (_tx, nonce) => {
    increments++;
    await new Promise(r => setTimeout(r, 5));
    sends++;
    assert.equal(nonce, welcomeNonce("guild:user", joined));
    state.messageId = snowflake(joined + 1000);
  };
  await Promise.all(Array.from({ length: 5 }, () => withWelcomeJoin("guild:user", joined, work)));
  assert.equal(sends, 1);
  assert.equal(increments, 1);
  assert.equal(state.locks, 5);
});
test("persisted welcomes survive handler restart but a genuine rejoin sends again", async () => {
  const state = setup();
  state.messageId = snowflake(joined + 1000);
  let sends = 0;
  const work = async () => { sends++; state.messageId = snowflake(joined + 61000); };
  await withWelcomeJoin("guild:user", joined, work);
  assert.equal(sends, 0);
  await withWelcomeJoin("guild:user", joined + 60000, work);
  assert.equal(sends, 1);
  assert.notEqual(welcomeNonce("guild:user", joined), welcomeNonce("guild:user", joined + 60000));
});
test("failed sends remain retryable with the same nonce", async () => {
  setup();
  let first;
  await assert.rejects(withWelcomeJoin("guild:user", joined, async (_tx, nonce) => {
    first = nonce;
    throw new Error("Discord unavailable");
  }), /Discord unavailable/);
  await withWelcomeJoin("guild:user", joined, async (_tx, nonce) => assert.equal(nonce, first));
});
test("message snowflakes compare join time without suppressing newer joins", () => {
  assert.equal(welcomeAlreadySent(snowflake(joined + 1000), joined), true);
  assert.equal(welcomeAlreadySent(snowflake(joined - 1000), joined), false);
  assert.equal(welcomeAlreadySent(undefined, joined), false);
  assert.equal(welcomeNonce("guild:user", joined).length, 24);
});
