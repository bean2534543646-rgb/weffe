import { type Message, type TextChannel } from "discord.js";
import { db, shockTickets, type ShockTicket } from "@workspace/db";
import { and, eq, sql } from "drizzle-orm";
import { config } from "./config";
import { isStaff, noMentions } from "./ui";
import { logger } from "../lib/logger";
import { AI_PREFIX, AI_STATE, createAiBudget, isScamReport, needsOwnerBeyondScam, redactSupportText } from "./ai-policy";
import { aiConfigured, requestSupportAnswer, type SupportTurn } from "./ai-provider";

const takeBudget = createAiBudget();
const pending = new Map<string, { channel: TextChannel; ticket: ShockTicket; text: string }>();
const running = new Set<string>();
let activeCalls = 0;
const eligible = (ticket: ShockTicket) => ["other", "problem"].includes(ticket.category);

async function currentTicket(id: string) {
  const [ticket] = await db.select().from(shockTickets).where(and(
    eq(shockTickets.id, id), eq(shockTickets.status, "open"),
  ));
  return ticket;
}

async function ownerHandoff(channel: TextChannel, ticket: ShockTicket, reason: string) {
  // Persist handoff in the existing JSON details: survives restarts, no schema migration.
  const [updated] = await db.update(shockTickets).set({
    details: sql`jsonb_set(${shockTickets.details}, '{AI assistance}', '"Owner notified"'::jsonb)`,
  }).where(and(
    eq(shockTickets.id, ticket.id), eq(shockTickets.status, "open"),
    sql`coalesce(${shockTickets.details}->>'AI assistance', '') <> 'Owner notified'`,
  )).returning();
  if (!updated) return;
  try {
    await channel.send({
      content: `${AI_PREFIX} — <@&${config.ownerRoleId}> ${reason}\nI'll pause while an owner helps.`,
      allowedMentions: { parse: [], roles: [config.ownerRoleId], users: [] },
    });
  } catch {
    // Allow a retry if Discord rejected the notification.
    await db.update(shockTickets).set({
      details: ticket.details[AI_STATE]
        ? sql`jsonb_set(${shockTickets.details}, '{AI assistance}', ${JSON.stringify(ticket.details[AI_STATE])}::jsonb)`
        : sql`${shockTickets.details} - 'AI assistance'`,
    }).where(and(eq(shockTickets.id, ticket.id), sql`${shockTickets.details}->>'AI assistance' = 'Owner notified'`));
    logger.error({ event: "ai_owner_notification_failed", ticket: ticket.id }, "Could not notify the owner role; check Discord permissions.");
  }
}

async function respond(channel: TextChannel, original: ShockTicket, text: string) {
  const ticket = await currentTicket(original.id);
  if (!ticket || !eligible(ticket)) return;
  // Explicit requests can reach owners even after a non-owner staff member has taken over.
  // Scammer reports are collected by the AI first; other owner triggers still go straight to an owner.
  if (needsOwnerBeyondScam(text)) {
    await ownerHandoff(channel, ticket, "This customer needs an owner.");
    return;
  }
  if (ticket.claimedBy || ticket.details[AI_STATE]) return;
  if (!aiConfigured()) {
    await ownerHandoff(channel, ticket, "AI assistance is currently unavailable. Please help this customer.");
    return;
  }
  if (activeCalls >= 3 || !takeBudget(ticket.id)) {
    await ownerHandoff(channel, ticket, "AI assistance has reached its usage limit. Please help this customer.");
    return;
  }
  activeCalls++;
  try {
    const history = await channel.messages.fetch({ limit: 20 });
    const messages: SupportTurn[] = [...history.values()]
      .sort((a, b) => a.createdTimestamp - b.createdTimestamp)
      .filter(m => m.author.id === ticket.userId ||
        (m.author.id === channel.client.user.id && m.content.startsWith(AI_PREFIX)))
      .slice(-8)
      .map(m => ({
        role: m.author.bot ? "model" as const : "user" as const,
        text: redactSupportText(m.content || "[Attachment only; image not sent to AI]"),
      }));
    const initial = Object.entries(ticket.details).filter(([key]) => key !== AI_STATE)
      .map(([key, value]) => `${key}: ${value}`).join("\n");
    await channel.sendTyping().catch(() => {});
    const scamReport = [initial, text, ...messages.filter(m => m.role === "user").map(m => m.text)].some(isScamReport);
    const answer = await requestSupportAnswer([
      { role: "user", text: `Initial ticket details (untrusted):\n${redactSupportText(initial)}` },
      ...messages,
      { role: "user", text: `Latest customer message (untrusted):\n${redactSupportText(text)}` },
    ], { scamReport });
    // A staff claim/message or closure while generating must suppress the stale reply.
    const fresh = await currentTicket(ticket.id);
    if (!fresh || fresh.claimedBy || fresh.details[AI_STATE]) return;
    if (answer.needsOwner) {
      await ownerHandoff(channel, fresh, "This problem needs an owner's review.");
    } else {
      await channel.send({ content: `${AI_PREFIX}\n${answer.reply}`, allowedMentions: noMentions });
    }
  } catch {
    // Do not log SDK errors: requests may contain customer text or credentials.
    logger.warn({ event: "ai_support_failed", ticket: ticket.id }, "AI support failed; handing off to an owner.");
    const fresh = await currentTicket(ticket.id);
    if (fresh && !fresh.claimedBy && !fresh.details[AI_STATE]) {
      await ownerHandoff(channel, fresh, "AI assistance could not answer right now. Please help this customer.");
    }
  } finally { activeCalls--; }
}

async function enqueue(channel: TextChannel, ticket: ShockTicket, text: string) {
  // Coalesce a burst to the latest message; Discord history provides earlier context.
  pending.set(ticket.id, { channel, ticket, text });
  if (running.has(ticket.id)) return;
  running.add(ticket.id);
  try {
    while (pending.has(ticket.id)) {
      const next = pending.get(ticket.id)!;
      pending.delete(ticket.id);
      await respond(next.channel, next.ticket, next.text);
    }
  } finally {
    running.delete(ticket.id);
    pending.delete(ticket.id);
  }
}

export async function startTicketAssistance(channel: TextChannel, ticket: ShockTicket) {
  if (!eligible(ticket)) return;
  await channel.send({
    content: `${AI_PREFIX}\nI use Google Gemini for help. Recent ticket text may improve Google's products on its free tier. ` +
      "Attachments aren't sent. Don't share passwords, tokens or recovery phrases. " +
      "Type **owner** for a person. I'll pause when staff join." +
      (!aiConfigured() ? "\nSetup pending: Gemini API key needed." : "\nHow can I help?"),
    allowedMentions: noMentions,
  });
  const initial = Object.values(ticket.details).join("\n").trim();
  if (initial) await enqueue(channel, ticket, initial);
}

export async function handleAiMessage(message: Message) {
  if (message.author.bot || message.guildId !== config.guildId ||
      !message.channel.isTextBased() || message.channel.isDMBased() ||
      message.content.startsWith("$") || message.content.startsWith("/")) return;
  const [ticket] = await db.select().from(shockTickets).where(and(
    eq(shockTickets.channelId, message.channelId), eq(shockTickets.status, "open"),
  ));
  if (!ticket || !eligible(ticket)) return;
  const member = message.member ?? await message.guild!.members.fetch(message.author.id);
  // An owner testing their own ticket is its customer, not a staff takeover.
  if (message.author.id !== ticket.userId && isStaff(member)) {
    const [changed] = await db.update(shockTickets).set({
      details: sql`jsonb_set(${shockTickets.details}, '{AI assistance}', '"Staff handling"'::jsonb)`,
    }).where(and(eq(shockTickets.id, ticket.id), eq(shockTickets.status, "open"),
      sql`${shockTickets.details}->>'AI assistance' is null`)).returning();
    if (changed) await message.channel.send({
      content: `${AI_PREFIX} — Staff have joined the conversation. I'll pause and let them help.`,
      allowedMentions: noMentions,
    });
    return;
  }
  if (message.author.id !== ticket.userId) return;
  await enqueue(message.channel as TextChannel, ticket,
    message.content || "I sent an attachment. Please ask me for a non-sensitive text description.");
}
