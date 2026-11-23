import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { build } from "esbuild";

const mocks = {
  "@workspace/db": "export const db={},shockDrafts={};",
  "drizzle-orm": "export const eq=()=>({});",
  "./config": "export const categories={},decorationTypes=[];export const isCategory=()=>true;",
  "./ui": `export const buttonRow=()=>({});
    export const embed=()=>({});
    export const emojiText=()=>"";
    export const modal=()=>({});
    export const noMentions={parse:[]};
    export const select=()=>({});
    export const ticketCategorySelect=()=>({id:"fresh-category-picker"});`,
  "./store": `export const getDraft=async()=>{throw new Error("This form expired or belongs to someone else. Please choose a category again.");};
    export const newDraft=async()=>({});
    export const saveDraft=async()=>{};`,
  "./tickets": "export const openTicket=async()=>null;",
};
const result = await build({
  entryPoints: [new URL("../src/bot/wizard.ts", import.meta.url).pathname],
  bundle: true,
  write: false,
  platform: "node",
  format: "esm",
  plugins: [{
    name: "expired-wizard-test-adapter",
    setup(builder) {
      builder.onResolve({ filter: /^(@workspace\/db|drizzle-orm|\.\/config|\.\/ui|\.\/store|\.\/tickets)$/ },
        args => ({ path: args.path, namespace: "mock" }));
      builder.onLoad({ filter: /.*/, namespace: "mock" }, args => ({
        contents: mocks[args.path],
        loader: "js",
      }));
    },
  }],
});
globalThis.require = createRequire(import.meta.url);
const { wizardStep } = await import(
  `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`,
);

test("an expired ticket form immediately offers a fresh category picker", async () => {
  let response;
  await wizardStep({
    guild: { id: "shock-market" },
    user: { id: "customer" },
    customId: "sm:w:expired-draft:quantity",
    reply: async payload => { response = payload; },
  });
  assert.match(response.content, /expired/i);
  assert.deepEqual(response.components, [{ id: "fresh-category-picker" }]);
  assert.equal(response.flags, 64);
});
