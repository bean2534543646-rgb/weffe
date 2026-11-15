import { PermissionFlagsBits, type Client, type Guild } from "discord.js";
import { db, shockTickets, shockSettings, type ShockTicket } from "@workspace/db";
import { and, eq } from "drizzle-orm";
import { closedEmbed, noMentions } from "./ui";
import { textChannel } from "./channels";
import { botError, getTicket } from "./store";
import { createTranscript, transcriptFile } from "./transcript";
import { deleteArchivedTicket } from "./close-operation";
import { autoCloseDm, idleProtected } from "./ticket-lifecycle";

type CloseRequest = {
  ticket: ShockTicket;
  guild: Guild;
  client: Client;
  actor: { id: string; name: string };
  reason: string;
  automatic?: { signal: AbortSignal };
  announce?: (message: string) => Promise<unknown>;
};
class ActivityResumed extends Error {}

function stillIdle(ticket: ShockTicket, original: ShockTicket) {
  return !idleProtected(ticket) && ticket.idleStage === "red" &&
    ticket.lastActivityAt.getTime() === original.lastActivityAt.getTime() &&
    ticket.idleStageAt.getTime() === original.idleStageAt.getTime();
}

/** Shared close path: manual and automatic closure obey the same archive checks. */
export async function closeTicketChannel(request: CloseRequest): Promise<boolean> {
  const { ticket, guild, client, actor, reason, automatic, announce } = request;
  const fresh = await getTicket(ticket.id);
  if (fresh.status !== "open" || (automatic && (automatic.signal.aborted || !stillIdle(fresh, ticket)))) return false;
  const [settings] = await db.select().from(shockSettings).where(eq(shockSettings.guildId, ticket.guildId));
  if (!settings?.transcriptChannelId) {
    throw new Error("Before tickets can be deleted, an owner must choose a private transcript-log channel with /ticketsettings. This ticket has been kept.");
  }
  if (settings.transcriptChannelId === ticket.channelId) {
    throw new Error("The transcript log cannot be the ticket being deleted. Choose a separate private staff channel with /ticketsettings.");
  }
  const log = await textChannel(guild, settings.transcriptChannelId);
  if (log.permissionsFor(guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel)) {
    throw new Error("The transcript-log channel is no longer private. Make it staff-only before closing. This ticket has been kept.");
  }
  const channel = await textChannel(guild, ticket.channelId!);
  if (!channel.deletable) throw new Error("The bot needs Manage Channels permission to delete this ticket. This ticket has been kept.");
  const conditions = [eq(shockTickets.id, ticket.id), eq(shockTickets.status, "open")];
  if (automatic) conditions.push(
    eq(shockTickets.idleStage, "red"), eq(shockTickets.lastActivityAt, ticket.lastActivityAt),
    eq(shockTickets.idleStageAt, ticket.idleStageAt),
  );
  if (automatic?.signal.aborted) return false;
  const [updated] = await db.update(shockTickets).set({
    status: "closing", closedAt: new Date(), closedBy: actor.id, closedName: actor.name, closeReason: reason,
  }).where(and(...conditions)).returning();
  if (!updated) return false;
  const oldPermission = channel.permissionOverwrites.cache.get(ticket.userId);
  const previousSend = oldPermission?.allow.has(PermissionFlagsBits.SendMessages) ? true :
    oldPermission?.deny.has(PermissionFlagsBits.SendMessages) ? false : null;
  const ensureIdle = automatic ? async () => {
    if (automatic.signal.aborted) throw new ActivityResumed();
    const latest = await getTicket(ticket.id);
    if (!["closing", "closed"].includes(latest.status) || !stillIdle(latest, ticket)) throw new ActivityResumed();
  } : undefined;
  try {
    await channel.permissionOverwrites.edit(ticket.userId, { SendMessages: false });
    await ensureIdle?.();
    const html = await createTranscript(channel, updated);
    let dmSent = false;
    const notifyCustomer = async () => {
      try {
        const user = await client.users.fetch(ticket.userId);
        await user.send({
          ...(automatic ? { content: autoCloseDm } : {}),
          embeds: [closedEmbed(updated)], files: [transcriptFile(html, channel.id)], allowedMentions: noMentions,
        });
        dmSent = true;
      } catch (error) { botError("transcript DM", error); }
    };
    await deleteArchivedTicket({
      saveTranscript: () => db.update(shockTickets).set({ transcript: html }).where(eq(shockTickets.id, ticket.id)),
      deliverArchive: () => log.send({
        embeds: [closedEmbed(updated)], files: [transcriptFile(html, channel.id)], allowedMentions: noMentions,
      }),
      // The automatic apology is sent only after successful deletion, never on a failed close.
      notifyCustomer: automatic ? async () => {} : notifyCustomer,
      markClosed: () => db.update(shockTickets).set({ status: "closed" }).where(eq(shockTickets.id, ticket.id)),
      announceDeletion: async () => {
        await announce?.(
          `The transcript is saved and was sent to the private staff log.${dmSent ? " A copy was also sent to the customer." : " The customer's DMs are unavailable."} Deleting this ticket channel now.`
        ).catch(error => botError("deletion notice", error));
      },
      deleteChannel: () => channel.delete(`Shock Market ticket closed by ${actor.id}; transcript archived`),
      ensureCanDelete: ensureIdle,
      afterDeletion: automatic ? notifyCustomer : undefined,
    });
    return true;
  } catch (error) {
    await db.update(shockTickets).set({ status: "open", closedAt: null, closedBy: null, closedName: null, closeReason: null })
      .where(eq(shockTickets.id, ticket.id));
    await channel.permissionOverwrites.edit(ticket.userId, { SendMessages: previousSend }).catch(e => botError("restore ticket access", e));
    if (error instanceof ActivityResumed) return false;
    botError("close and delete ticket", error);
    throw new Error("Couldn't safely finish archiving and deleting this ticket, so the channel has been kept. Check the private transcript-log channel and bot permissions, then try Close again.");
  }
}
