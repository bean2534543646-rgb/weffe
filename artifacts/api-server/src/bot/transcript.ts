import { AttachmentBuilder, type TextChannel } from "discord.js";
import type { ShockTicket } from "@workspace/db";
import { gzipSync } from "node:zlib";

const esc = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, c =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const safeUrl = (url: string) => /^https:\/\//i.test(url) ? esc(url) : "#";

export async function createTranscript(channel: TextChannel, ticket: ShockTicket) {
  const pages: string[][] = [];
  let before: string | undefined;
  while (true) {
    const messages = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    if (!messages.size) break;
    const page = [...messages.values()].sort((a, b) => a.createdTimestamp - b.createdTimestamp);
    pages.push(page.map(m => `<article>
      <header><strong>${esc(m.member?.displayName ?? m.author.username)}</strong>
      <span>${esc(m.author.id)} · ${esc(m.createdAt.toISOString())}${m.editedAt ? ` · Edited ${esc(m.editedAt.toISOString())}` : ""}${m.author.bot ? " · BOT" : ""}</span></header>
      ${m.reference?.messageId ? `<small>Reply to ${esc(m.reference.messageId)}</small>` : ""}
      <pre>${esc(m.content)}</pre>
      ${m.embeds.map(e => `<section class="embed"><strong>${esc(e.title)}</strong><pre>${esc(e.description)}</pre>
        ${(e.fields ?? []).map(f => `<b>${esc(f.name)}</b><pre>${esc(f.value)}</pre>`).join("")}
        ${e.image?.url ? `<p><a href="${safeUrl(e.image.url)}">Embedded image</a></p>` : ""}
        ${e.url ? `<a href="${safeUrl(e.url)}">Embed link</a>` : ""}
        <small>${esc(e.footer?.text)}</small></section>`).join("")}
      ${m.attachments.map(a => `<p><a href="${safeUrl(a.url)}" rel="noreferrer">${esc(a.name)} (${a.size} bytes)</a></p>`).join("")}
      ${m.stickers.map(s => `<p>Sticker: ${esc(s.name)}</p>`).join("")}
      ${m.reactions.cache.size ? `<small>Reactions: ${esc(m.reactions.cache.map(r => `${r.emoji.name} ${r.count}`).join(", "))}</small>` : ""}
      <small>Message ${esc(m.id)} · Type ${m.type}</small>
      </article>`));
    const next = page[0]?.id;
    if (!next || next === before) throw new Error("Transcript pagination stopped unexpectedly. Ticket was not closed.");
    before = next;
  }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; base-uri 'none'">
    <title>Shock Market · ${esc(channel.name)}</title>
    <style>body{margin:0;background:#0b1426;color:#dce6fa;font:15px/1.6 system-ui,sans-serif}main{max-width:1000px;margin:auto;padding:36px 24px}h1{color:#83b3ff}article{border-top:1px solid #263755;padding:20px 0}header{display:flex;gap:18px;flex-wrap:wrap}span,small{color:#a0b1ca}pre{font:inherit;white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0}.embed{background:#15233c;border-left:4px solid #548ffa;padding:18px;margin:10px 0}a{color:#8ebcff}dt{font-weight:bold}dd{margin:0 0 12px;white-space:pre-wrap;overflow-wrap:anywhere}</style>
    </head><body><main><h1>Shock Market | Ticket Closed</h1>
    <dl>${Object.entries({
      Client: `${ticket.username} (${ticket.userId})`, Category: ticket.category,
      ...ticket.details, "Closed by": ticket.closedName, Status: "Closed",
      "Ticket ID": channel.id, Reason: ticket.closeReason,
      Opened: ticket.createdAt.toISOString(), Closed: ticket.closedAt?.toISOString(),
    }).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>
    <p>This file contains all messages still available to the bot at closing time. Deleted messages cannot be recovered.
    Attachments are linked to Discord; those links may expire. Keep important proof separately.</p>
    ${pages.reverse().flat().join("\n")}</main></body></html>`;
}

export function transcriptFile(html: string, channelId: string) {
  const buffer = Buffer.from(html, "utf8");
  const compressed = buffer.length > 7 * 1024 * 1024;
  const data = compressed ? gzipSync(buffer) : buffer;
  if (data.length > 7 * 1024 * 1024) throw new Error("Transcript is too large for Discord. The channel has been kept; contact the owner to export the saved transcript.");
  return new AttachmentBuilder(data, { name: `transcript-${channelId}.html${compressed ? ".gz" : ""}` });
}
