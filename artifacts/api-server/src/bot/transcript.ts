import { AttachmentBuilder, type Message, type TextChannel } from "discord.js";
import type { ShockTicket } from "@workspace/db";
import { gzipSync } from "node:zlib";
import { AI_PREFIX } from "./ai-policy";

/** Plain "Name: message" lines. Bot panels and notices are left out; AI answers stay. */
function line(m: Message): string | null {
  let text = m.cleanContent;
  if (m.author.bot) {
    if (!text.startsWith(`${AI_PREFIX}\n`) || text.startsWith(`${AI_PREFIX}\nI use Google Gemini`)) return null;
    text = text.slice(AI_PREFIX.length + 1);
  }
  const said = [
    text,
    ...m.attachments.map(a => `[file: ${a.name}] ${a.url}`),
    ...m.stickers.map(s => `[sticker: ${s.name}]`),
  ].filter(Boolean).join("\n");
  if (!said) return null;
  const name = m.author.bot ? "AI" : m.member?.displayName ?? m.author.username;
  return `${name}: ${said}`;
}

export async function createTranscript(channel: TextChannel) {
  const messages: Message[] = [];
  let before: string | undefined;
  while (true) {
    const fetched = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    if (!fetched.size) break;
    const page = [...fetched.values()].sort((a, b) => a.createdTimestamp - b.createdTimestamp);
    messages.unshift(...page);
    const next = page[0]?.id;
    if (!next || next === before) throw new Error("Transcript pagination stopped unexpectedly. Ticket was not closed.");
    before = next;
  }
  return messages.map(line).filter(Boolean).join("\n") || "No messages were sent in this ticket.";
}

export function transcriptFile(text: string, ticket: ShockTicket) {
  const buffer = Buffer.from(text, "utf8");
  const compressed = buffer.length > 7 * 1024 * 1024;
  const data = compressed ? gzipSync(buffer) : buffer;
  if (data.length > 7 * 1024 * 1024) throw new Error("Transcript is too large for Discord. The channel has been kept; contact the owner to export the saved transcript.");
  const name = `${ticket.category}-${ticket.username}`.replace(/[^\w.-]+/g, "_");
  return new AttachmentBuilder(data, { name: `transcript-${name}.txt${compressed ? ".gz" : ""}` });
}
