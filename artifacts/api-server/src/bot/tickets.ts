import {
  ChannelType, MessageFlags, PermissionFlagsBits, type Guild, type GuildMember,
  type TextChannel, type Client, type ButtonInteraction, type ModalSubmitInteraction,
} from "discord.js";
import { db, shockTickets, shockSettings, type OrderDetails, type ShockTicket } from "@workspace/db";
import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { categories, config, type Category } from "./config";
import { buttonRow, closedEmbed, display, isStaff, modal, noMentions, ticketButtons, ticketEmbed } from "./ui";
import { botError, getTicket } from "./store";
import { createTranscript, transcriptFile } from "./transcript";
import { deleteArchivedTicket } from "./close-operation";
import { startTicketAssistance } from "./ai";

export async function textChannel(guild: Guild, id: string): Promise<TextChannel> {
  const channel = await guild.channels.fetch(id);
  if (channel?.type !== ChannelType.GuildText) throw new Error(`Configured channel ${id} is missing or isn't a text channel.`);
  return channel;
}

export async function openTicket(guild: Guild, member: GuildMember, category: Category, details: OrderDetails) {
  const [existing] = await db.select().from(shockTickets).where(and(
    eq(shockTickets.guildId, guild.id), eq(shockTickets.userId, member.id), eq(shockTickets.category, category),
    inArray(shockTickets.status, ["creating", "open", "closing"])
  ));
  if (existing) {
    if (existing.channelId) return `<#${existing.channelId}>`;
    throw new Error("Your ticket is already being created. Please wait a moment.");
  }
  const parent = await guild.channels.fetch(categories[category].parent);
  if (parent?.type !== ChannelType.GuildCategory) throw new Error(`The ${categories[category].label} category is missing. Ask the owner to check its category ID.`);
  await Promise.all([guild.roles.fetch(config.ownerRoleId), guild.roles.fetch(config.staffRoleId)]);
  if (!guild.roles.cache.has(config.staffRoleId) || !guild.roles.cache.has(config.ownerRoleId)) throw new Error("Configured staff or owner role is missing.");
  const id = randomUUID();
  let ticket: ShockTicket;
  try {
    [ticket] = await db.insert(shockTickets).values({
      id, guildId: guild.id, userId: member.id, username: member.displayName, category, details,
    }).returning() as [ShockTicket];
  } catch (error) {
    if ((error as { cause?: { code?: string }; code?: string }).cause?.code === "23505" || (error as { code?: string }).code === "23505") {
      throw new Error("You already have an active ticket in this category. Please wait or use that ticket.");
    }
    throw error;
  }
  let channel: TextChannel | undefined;
  try {
    const access = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks];
    channel = await guild.channels.create({
      name: `${category}-${member.user.username.replace(/[^a-zA-Z0-9-]/g, "").slice(0, 50) || "customer"}-${id.slice(0, 4)}`,
      type: ChannelType.GuildText, parent: parent.id, topic: `Shock Market | ${id} | Customer ${member.id}`,
      permissionOverwrites: [
        { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
        { id: member.id, allow: access },
        { id: config.staffRoleId, allow: access },
        { id: config.ownerRoleId, allow: access },
        { id: guild.client.user.id, allow: [...access, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageRoles] },
      ],
    });
    await db.update(shockTickets).set({ channelId: channel.id }).where(eq(shockTickets.id, id));
    const header = await channel.send({
      content: `<@${member.id}> <@&${config.staffRoleId}>`,
      embeds: [ticketEmbed(guild, ticket)], components: [ticketButtons(id)],
      allowedMentions: { parse: [], roles: [config.staffRoleId], users: [member.id] },
    });
    await channel.send({
      content: `Please read our terms before making any purchase: https://discord.com/channels/${config.guildId}/${config.tosChannelId}\n` +
        "If you say “I already know”, we consider that you know the terms of service.",
      allowedMentions: noMentions,
    });
    await db.update(shockTickets).set({ status: "open", headerMessageId: header.id }).where(eq(shockTickets.id, id));
    void startTicketAssistance(channel, ticket).catch(() => {
      // An AI outage must not undo ticket creation.
      botError("AI introduction", new Error("Could not introduce AI assistance in the ticket."));
    });
    return `<#${channel.id}>`;
  } catch (error) {
    // Keep a channel that may already contain a message; never silently delete customer data.
    await db.update(shockTickets).set({ status: channel ? "open" : "failed" }).where(eq(shockTickets.id, id));
    if (channel) {
      botError("ticket header", error);
      return `<#${channel.id}> — the ticket was created, but part of its header failed. Staff can use /transcript here.`;
    }
    throw error;
  }
}

export async function ticketMember(interaction: ButtonInteraction | ModalSubmitInteraction, ticket: ShockTicket) {
  if (!interaction.guild || interaction.guildId !== ticket.guildId || interaction.channelId !== ticket.channelId) {
    throw new Error("Use these buttons inside their original ticket.");
  }
  return interaction.guild.members.fetch(interaction.user.id);
}

export async function ticketButton(interaction: ButtonInteraction) {
  const [, action, id] = interaction.customId.split(":");
  const ticket = await getTicket(id!);
  const member = await ticketMember(interaction, ticket);
  if (ticket.status !== "open") throw new Error("This ticket is already closed or being closed.");
  if (action === "claim") {
    if (!isStaff(member)) throw new Error("Only the Shock Market team can claim tickets.");
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const [updated] = await db.update(shockTickets).set({ claimedBy: member.id, claimedName: member.displayName })
      .where(and(eq(shockTickets.id, ticket.id), isNull(shockTickets.claimedBy), eq(shockTickets.status, "open"))).returning();
    if (!updated) return interaction.editReply("This ticket has already been claimed.");
    await interaction.message.edit({ components: [ticketButtons(ticket.id, member.displayName)] });
    await interaction.editReply(`You claimed this ticket.`);
    const channel = await textChannel(interaction.guild!, ticket.channelId!);
    await channel.send({ content: `This ticket is now being handled by **${display(member.displayName)}**.`, allowedMentions: noMentions });
    return undefined;
  }
  if (!isStaff(member) && ticket.userId !== member.id) throw new Error("Only the customer or staff can close this ticket.");
  return interaction.showModal(modal(`sm:closeform:${ticket.id}`, "Close and delete ticket", [
    { id: "reason", label: "Closing deletes this channel — reason", paragraph: true, max: 800 },
  ]));
}

export async function closeTicket(interaction: ModalSubmitInteraction) {
  const id = interaction.customId.split(":")[2]!;
  const ticket = await getTicket(id);
  const member = await ticketMember(interaction, ticket);
  if (!isStaff(member) && ticket.userId !== member.id) throw new Error("You cannot close this ticket.");
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const [settings] = await db.select().from(shockSettings).where(eq(shockSettings.guildId, ticket.guildId));
  if (!settings?.transcriptChannelId) {
    throw new Error("Before tickets can be deleted, an owner must choose a private transcript-log channel with /ticketsettings. This ticket has been kept.");
  }
  if (settings.transcriptChannelId === ticket.channelId) {
    throw new Error("The transcript log cannot be the ticket being deleted. Choose a separate private staff channel with /ticketsettings.");
  }
  const log = await textChannel(interaction.guild!, settings.transcriptChannelId);
  if (log.permissionsFor(interaction.guild!.roles.everyone)?.has(PermissionFlagsBits.ViewChannel)) {
    throw new Error("The transcript-log channel is no longer private. Make it staff-only before closing. This ticket has been kept.");
  }
  const channel = await textChannel(interaction.guild!, ticket.channelId!);
  if (!channel.deletable) {
    throw new Error("The bot needs Manage Channels permission to delete this ticket. This ticket has been kept.");
  }
  const [updated] = await db.update(shockTickets).set({
    status: "closing", closedAt: new Date(), closedBy: member.id, closedName: member.displayName,
    closeReason: interaction.fields.getTextInputValue("reason"),
  }).where(and(eq(shockTickets.id, id), eq(shockTickets.status, "open"))).returning();
  if (!updated) return interaction.editReply("This ticket is already closed or being closed.");
  const previousSendPermission = channel.permissionOverwrites.cache.get(ticket.userId);
  const previousSend = previousSendPermission?.allow.has(PermissionFlagsBits.SendMessages) ? true :
    previousSendPermission?.deny.has(PermissionFlagsBits.SendMessages) ? false : null;
  try {
    // Stop new customer messages before the snapshot. Staff should not post while closing.
    await channel.permissionOverwrites.edit(ticket.userId, { SendMessages: false });
    const html = await createTranscript(channel, updated);
    let dmSent = false;
    await deleteArchivedTicket({
      saveTranscript: () => db.update(shockTickets).set({ transcript: html }).where(eq(shockTickets.id, id)),
      deliverArchive: () => log.send({
        embeds: [closedEmbed(updated)], files: [transcriptFile(html, channel.id)], allowedMentions: noMentions,
      }),
      notifyCustomer: async () => {
        try {
          const user = await interaction.client.users.fetch(ticket.userId);
          await user.send({ embeds: [closedEmbed(updated)], files: [transcriptFile(html, channel.id)], allowedMentions: noMentions });
          dmSent = true;
        } catch (error) {
          // A staff-log copy is already delivered; closed DMs must not block closing.
          botError("transcript DM", error);
        }
      },
      markClosed: () => db.update(shockTickets).set({ status: "closed" }).where(eq(shockTickets.id, id)),
      announceDeletion: async () => {
        await interaction.editReply(
          `The transcript is saved and was sent to the private staff log.${dmSent ? " A copy was also sent to the customer." : " The customer's DMs are unavailable."} Deleting this ticket channel now.`
        ).catch(error => botError("deletion notice", error));
      },
      deleteChannel: () => channel.delete(`Shock Market ticket closed by ${member.id}; transcript archived`),
    });
    return;
  } catch (error) {
    // Only a successful archive is allowed to lead to deletion. Failure leaves a usable ticket.
    await db.update(shockTickets).set({ status: "open", closedAt: null, closedBy: null, closedName: null, closeReason: null })
      .where(eq(shockTickets.id, id));
    await channel.permissionOverwrites.edit(ticket.userId, { SendMessages: previousSend }).catch(e => botError("restore ticket access", e));
    botError("close and delete ticket", error);
    throw new Error("Couldn't safely finish archiving and deleting this ticket, so the channel has been kept. Check the private transcript-log channel and bot permissions, then try Close again.");
  }
}

export async function recordActivity(channelId: string) {
  await db.update(shockTickets).set({ lastActivityAt: new Date(), reminderSentAt: null }).where(and(
    eq(shockTickets.channelId, channelId), eq(shockTickets.status, "open")
  ));
}

export async function idleReminders(client: Client) {
  const cutoff = new Date(Date.now() - config.idleMs);
  const idle = await db.select().from(shockTickets).where(and(
    eq(shockTickets.status, "open"), lt(shockTickets.lastActivityAt, cutoff), isNull(shockTickets.reminderSentAt)
  ));
  for (const ticket of idle) {
    try {
      const guild = client.guilds.cache.get(ticket.guildId);
      if (!guild || !ticket.channelId) continue;
      // CAS prevents multiple timer ticks from sending the same reminder.
      const [won] = await db.update(shockTickets).set({ reminderSentAt: new Date() }).where(and(
        eq(shockTickets.id, ticket.id), isNull(shockTickets.reminderSentAt), lt(shockTickets.lastActivityAt, cutoff),
        eq(shockTickets.status, "open")
      )).returning();
      if (!won) continue;
      try {
        const channel = await textChannel(guild, ticket.channelId);
        await channel.send({
          content: "Thanks for being patient, our staff team is currently busy. We'll be with you shortly!",
          allowedMentions: noMentions,
        });
      } catch (error) {
        await db.update(shockTickets).set({ reminderSentAt: null }).where(eq(shockTickets.id, ticket.id));
        throw error;
      }
    } catch (error) { botError("idle reminder", error); }
  }
}

export async function recoverTickets(guild: Guild) {
  // The gateway may restart mid-create or mid-close. Recover from saved channel IDs.
  const interrupted = await db.select().from(shockTickets).where(and(
    eq(shockTickets.guildId, guild.id), inArray(shockTickets.status, ["creating", "closing"])
  ));
  for (const ticket of interrupted) {
    let channelId = ticket.channelId;
    if (!channelId) {
      const channels = await guild.channels.fetch();
      channelId = channels.find(c => c?.type === ChannelType.GuildText && c.topic?.includes(ticket.id))?.id ?? null;
    }
    if (channelId) {
      const channel = await textChannel(guild, channelId);
      await channel.permissionOverwrites.edit(ticket.userId, { SendMessages: true });
      await db.update(shockTickets).set({ channelId, status: "open" }).where(eq(shockTickets.id, ticket.id));
      await channel.send({ content: "The bot restarted while handling this ticket. Your ticket is open and your messages have been kept.", components: [ticketButtons(ticket.id, ticket.claimedName)], allowedMentions: noMentions });
    } else {
      await db.update(shockTickets).set({ status: "failed" }).where(eq(shockTickets.id, ticket.id));
    }
  }
}
