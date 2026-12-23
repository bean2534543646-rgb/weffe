import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { PgDialect } from "drizzle-orm/pg-core";

// Exercise real orchestration with fake Discord/DB/Gemini adapters; no live API,
// customer messages, role pings or production database are used.
const schemaPath = new URL("../../../lib/db/src/schema/shock.ts", import.meta.url).pathname;
const mocks = {
  "@google/genai": `export class GoogleGenAI {
    models = { generateContent: async request => {
      const t=globalThis.__supportTest; t.requests.push(request);
      if(t.providerError) throw new Error("PRIVATE_PROVIDER_ERROR");
      return {text:JSON.stringify(t.answer)};
    }};
  }`,
  "@workspace/db": `export {shockTickets} from ${JSON.stringify(schemaPath)};
    export const db = {
      select:()=>({from:()=>({where:async()=>globalThis.__supportTest.ticket.status === "open"
        ? [structuredClone(globalThis.__supportTest.ticket)] : []})}),
      update:()=>({set:values=>({where:()=>({
        returning:async()=>globalThis.__supportTest.apply(values),
        then:resolve=>resolve(globalThis.__supportTest.apply(values))
      })})})
    };`,
  "./ui": `export const noMentions={parse:[]};
    export const isStaff=member=>Boolean(member.staff);`,
  "../lib/logger": `export const logger={warn:()=>{},error:()=>{}};`,
};
const result = await build({
  entryPoints: [new URL("../src/bot/ai.ts", import.meta.url).pathname],
  bundle: true, platform: "node", format: "esm", write: false,
  plugins: [{
    name: "support-test-adapters",
    setup(builder) {
      builder.onResolve({ filter: /^(@google\/genai|@workspace\/db|\.\/ui|\.\.\/lib\/logger)$/ },
        args => ({ path: args.path, namespace: "mock" }));
      builder.onLoad({ filter: /.*/, namespace: "mock" },
        args => ({ contents: mocks[args.path], loader: "js", resolveDir: process.cwd() }));
    },
  }],
});
const ai = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`);
let sequence = 0;
function setup(category = "other") {
  process.env.AI_ASSISTANCE_ENABLED = "true";
  process.env.GEMINI_API_KEY = "test-key-never-sent";
  const t = globalThis.__supportTest = {
    ticket: { id: `test-${++sequence}`, category, userId: "customer", guildId: "1546266739057234002",
      status: "open", claimedBy: null, details: {} },
    requests: [], sends: [], answer: { reply: "Try Discord's settings.", needs_owner: false },
  };
  t.apply = values => {
    if (t.ticket.status !== "open") return [];
    const expression = new PgDialect().sqlToQuery(values.details).sql;
    const next = expression.includes("Owner notified") ? "Owner notified" : "Staff handling";
    if (t.ticket.details["AI assistance"] === next) return [];
    t.ticket.details["AI assistance"] = next;
    return [structuredClone(t.ticket)];
  };
  const history = [
    { author: { id: "customer", bot: false }, content: "How do I change my avatar?", createdTimestamp: 1 },
    { author: { id: "staff", bot: false }, content: "PRIVATE_STAFF_MESSAGE", createdTimestamp: 2 },
  ];
  t.channel = {
    id: "channel", client: { user: { id: "bot" } },
    isTextBased: () => true, isDMBased: () => false,
    send: async payload => { t.sends.push(payload); },
    sendTyping: async () => {},
    messages: { fetch: async () => new Map(history.map((m, i) => [i, m])) },
  };
  t.message = (text, staff = false) => ({
    author: { id: staff ? "staff" : "customer", bot: false }, member: { staff },
    guildId: "1546266739057234002", channelId: "channel", channel: t.channel, content: text,
  });
  return t;
}

test("normal customer question calls AI, excludes staff text, and never pings", async () => {
  const t = setup();
  await ai.handleAiMessage(t.message("How do I change my avatar?"));
  assert.equal(t.requests.length, 1);
  assert.equal(t.requests[0].model, "gemini-3.5-flash-lite");
  assert.equal(JSON.stringify(t.requests).includes("PRIVATE_STAFF_MESSAGE"), false);
  assert.match(t.sends[0].content, /Try Discord/);
  assert.deepEqual(t.sends[0].allowedMentions, { parse: [] });
});
test("owner requests bypass AI and persist a single owner-role notification", async () => {
  const t = setup();
  await ai.handleAiMessage(t.message("owner please"));
  await ai.handleAiMessage(t.message("owner please"));
  assert.equal(t.requests.length, 0);
  assert.equal(t.sends.length, 1);
  assert.deepEqual(t.sends[0].allowedMentions.roles, ["1546617510936445008"]);
  assert.equal(t.ticket.details["AI assistance"], "Owner notified");
});
test("a staff reply pauses subsequent customer AI replies", async () => {
  const t = setup();
  await ai.handleAiMessage(t.message("Let me help.", true));
  await ai.handleAiMessage(t.message("How do I change my avatar?"));
  assert.equal(t.requests.length, 0);
  assert.equal(t.ticket.details["AI assistance"], "Staff handling");
});
test("a staff member opening their own ticket can talk to AI as the customer", async () => {
  const t = setup();
  const message = t.message("How do I change my avatar?");
  message.member.staff = true;
  await ai.handleAiMessage(message);
  assert.equal(t.requests.length, 1);
  assert.equal(t.ticket.details["AI assistance"], undefined);
  assert.match(t.sends[0].content, /Try Discord/);
});
test("claimed tickets and unrelated categories never call AI", async () => {
  const claimed = setup();
  claimed.ticket.claimedBy = "staff";
  await ai.handleAiMessage(claimed.message("hello"));
  assert.equal(claimed.requests.length, 0);
  const otherCategory = setup("nitro");
  await ai.handleAiMessage(otherCategory.message("hello"));
  assert.equal(otherCategory.requests.length, 0);
  assert.equal(otherCategory.sends.length, 0);
});
test("provider errors and model uncertainty hand off instead of inventing answers", async () => {
  const failed = setup();
  failed.providerError = true;
  await ai.handleAiMessage(failed.message("How do I change my avatar?"));
  assert.equal(failed.ticket.details["AI assistance"], "Owner notified");
  assert.equal(JSON.stringify(failed.sends).includes("PRIVATE_PROVIDER_ERROR"), false);
  const uncertain = setup();
  uncertain.answer = { reply: "An owner should review this.", needs_owner: true };
  await ai.handleAiMessage(uncertain.message("Can you check this?"));
  assert.equal(uncertain.ticket.details["AI assistance"], "Owner notified");
});
test("missing API configuration explicitly hands off, with no pretend AI response", async () => {
  const t = setup();
  delete process.env.GEMINI_API_KEY;
  await ai.handleAiMessage(t.message("Hello"));
  assert.equal(t.requests.length, 0);
  assert.match(t.sends[0].content, /unavailable/);
});
test("long model output is shortened before posting to Discord", async () => {
  const t = setup();
  t.answer.reply = "Open Discord settings. " + "This is an unnecessarily long explanation. ".repeat(40);
  await ai.handleAiMessage(t.message("How do I change my avatar?"));
  const reply = t.sends[0].content.replace("**Shock AI**\n", "");
  assert.ok(reply.length <= 320);
  assert.ok(reply.split(/\s+/).length <= 50);
});
test("Gemini is enabled by a key without requiring an extra enable flag", async () => {
  const t = setup();
  delete process.env.AI_ASSISTANCE_ENABLED;
  await ai.handleAiMessage(t.message("How do I change my avatar?"));
  assert.equal(t.requests.length, 1);
});
test("explicitly disabling assistance never calls Gemini", async () => {
  const t = setup();
  process.env.AI_ASSISTANCE_ENABLED = "false";
  await ai.handleAiMessage(t.message("Hello"));
  assert.equal(t.requests.length, 0);
});
test("a scammer report goes to the AI in scammer mode instead of straight to an owner", async () => {
  const t = setup("problem");
  t.ticket.details = { Details: "report scammer" };
  t.answer = { reply: "Hi! Hola! Bonjour! Which language do you speak?", needs_owner: false };
  await ai.handleAiMessage(t.message("report scammer"));
  assert.equal(t.requests.length, 1);
  assert.match(t.requests[0].config.systemInstruction, /SCAMMER REPORT MODE/);
  assert.match(t.sends[0].content, /Which language/);
  assert.equal(t.ticket.details["AI assistance"], undefined);
});
test("normal tickets do not get scammer mode", async () => {
  const t = setup("problem");
  await ai.handleAiMessage(t.message("How do I change my avatar?"));
  assert.doesNotMatch(t.requests[0].config.systemInstruction, /SCAMMER REPORT MODE/);
});
test("the scammer flow still hands off to an owner when the AI has the evidence", async () => {
  const t = setup("problem");
  t.ticket.details = { Details: "report scammer" };
  t.answer = { reply: "Gracias. Los dueños lo revisarán.", needs_owner: true };
  await ai.handleAiMessage(t.message("Español. His id is 123456789012345678"));
  assert.equal(t.ticket.details["AI assistance"], "Owner notified");
});
