import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const result = await build({
  entryPoints: [new URL("../src/bot/transcript.ts", import.meta.url).pathname],
  bundle: true, write: false, platform: "node", format: "esm", external: ["node:*"],
  plugins: [{ name: "discord-stub", setup(b) {
    b.onResolve({ filter: /^discord\.js$/ }, () => ({ path: "discord", namespace: "stub" }));
    b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export class AttachmentBuilder{}" }));
  } }],
});
const { createTranscript } = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`);

const message = (id, name, content, { bot = false, files = [] } = {}) => ({
  id: String(id), createdTimestamp: id, cleanContent: content, author: { username: name, bot },
  attachments: files, stickers: [],
});
const channel = list => ({ messages: { fetch: async ({ before }) => {
  const page = list.filter(m => !before || Number(m.id) < Number(before));
  return new Map(page.map(m => [m.id, m]));
} } });

test("lists only who said what, oldest first", async () => {
  const text = await createTranscript(channel([
    message(6, "owner", "", { files: [{ name: "proof.png", url: "https://x/proof.png" }] }),
    message(5, "Shock", "**Shock AI**\nCheck your settings.", { bot: true }),
    message(4, "Shock", "**Shock AI**\nI use Google Gemini for help.", { bot: true }),
    message(3, "Shock", "**Shock AI** — Staff have joined.", { bot: true }),
    message(2, "jane", "<b>hi</b>"),
    message(1, "Shock", "@jane", { bot: true }),
  ]));
  assert.equal(text, "jane: <b>hi</b>\nAI: Check your settings.\nowner: [file: proof.png] https://x/proof.png");
});

test("an empty ticket still produces a readable file", async () => {
  assert.equal(await createTranscript(channel([])), "No messages were sent in this ticket.");
});
