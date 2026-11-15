import type { Guild } from "discord.js";
import { db, shockTickets } from "@workspace/db";
import { and, eq } from "drizzle-orm";
import { textChannel } from "./channels";
import { isOwner } from "./ui";
import { botError, getTicket } from "./store";
import { conversationUpdate, ticketChannelName } from "./ticket-lifecycle";
import { scheduleTicketName, ticketJob } from "./ticket-queue";

/** Check pre-upgrade tickets before any inactivity timer is allowed to delete them. */
export async function checkExistingConversations(guild: Guild) {
  const tickets = await db.select().from(shockTickets).where(and(
    eq(shockTickets.guildId, guild.id), eq(shockTickets.status, "open"),
    eq(shockTickets.conversationChecked, false),
  ));
  const owners = new Map<string, boolean>();
  for (const ticket of tickets) {
    if (!ticket.channelId) continue;
    try {
      await ticketJob(ticket.channelId, async () => {
        const current = await getTicket(ticket.id);
        if (current.status !== "open" || current.conversationChecked) return;
        const channel = await textChannel(guild, ticket.channelId!);
        let ownerSpoken = current.ownerSpoken;
        let clientSpoken = current.clientSpoken;
        let before: string | undefined;
        while (!ownerSpoken || !clientSpoken) {
          const messages = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
          if (!messages.size) break;
          for (const message of messages.values()) {
            if (message.author.bot) continue;
            if (message.author.id === current.userId) clientSpoken = true;
            else if (!ownerSpoken) {
              if (!owners.has(message.author.id)) {
                const member = await guild.members.fetch(message.author.id).catch(error => {
                  if ((error as { code?: number }).code === 10007) return null;
                  throw error;
                });
                owners.set(message.author.id, Boolean(member && isOwner(member)));
              }
              if (owners.get(message.author.id)) ownerSpoken = true;
            }
            if (ownerSpoken && clientSpoken) break;
          }
          before = messages.last()!.id;
          if (messages.size < 100) break;
        }
        const protectedStage = ownerSpoken && clientSpoken
          ? conversationUpdate({ ...current, ownerSpoken, clientSpoken }).idleStage : current.idleStage;
        await db.update(shockTickets).set({
          ownerSpoken, clientSpoken, conversationChecked: true, idleStage: protectedStage,
        }).where(and(eq(shockTickets.id, current.id), eq(shockTickets.status, "open")));
        scheduleTicketName(channel, ticketChannelName({ ...current, idleStage: protectedStage }));
      });
    } catch (error) {
      // An incomplete history check must keep this ticket exempt from automatic deletion.
      botError("ticket conversation history; automatic closure paused", error);
    }
  }
}
