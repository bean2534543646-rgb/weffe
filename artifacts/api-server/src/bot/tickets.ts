import {
  ChannelType, MessageFlags, PermissionFlagsBits, type Guild, type GuildMember,
  type TextChannel, type Client, type ButtonInteraction, type ModalSubmitInteraction, type Message,
} from "discord.js";
import { db, shockTickets, type OrderDetails, type ShockTicket } from "@workspace/db";
import { and, eq, inArray, isNull, lt } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { categories, config, type Category } from "./config";
import { display, isStaff, modal, noMentions, ticketButtons, ticketEmbed } from "./ui";
import { botError, getTicket } from "./store";
import { startTicketAssistance } from "./ai";
import { textChannel } from "./channels";
import { closeTicketChannel } from "./ticket-closing";
import { conversationUpdate, nextIdleAction, ticketChannelName } from "./ticket-lifecycle";
import { scheduleTicketName, ticketJob } from "./ticket-queue";
export { textChannel } from "./channels";
const automaticCloses = new Map<string, AbortController>();
const pendingHumanActivity = new Map<string, number>();
const unrecordedHumanActivity = new Set<string>();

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
      id, guildId: guild.id, userId: member.id, username: member.displayName, category, details, conversationChecked: true,
    }).returning() as [ShockTicket];
  } catch (error) {
    if ((error as { cause?: { code?: string }; code?: string }).cause?.code === "23505" || (error as { code?: string }).code === "23505") {
      throw new Error("You already have an active ticket in this category. Please wait or use that ticket.");
    }
    throw error;
  }
  let channel: TextChannel | undefined;
  const pingRoles = [config.staffRoleId, ...config.extraPingRoleIds];
  try {
    const access = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks];
    channel = await guild.channels.create({
      name: ticketChannelName(ticket),
      type: ChannelType.GuildText, parent: parent.id, topic: `Shock Market | ${id} | Customer ${member.id}`,
      permissionOverwrites: [
        { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
        { id: member.id, allow: access },
        { id: config.staffRoleId, allow: access },
        { id: config.ownerRoleId, allow: access },
        ...config.ticketAccessUserIds.filter(id => id !== member.id).map(id => ({ id, allow: access })),
        { id: guild.client.user.id, allow: [...access, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageRoles] },
      ],
    });
    await db.update(shockTickets).set({ channelId: channel.id }).where(eq(shockTickets.id, id));
    const header = await channel.send({
      content: `<@${member.id}> ${pingRoles.map(r => `<@&${r}>`).join(" ")}`,
      embeds: [ticketEmbed(guild, ticket)], components: [ticketButtons(id)],
      allowedMentions: { parse: [], roles: pingRoles, users: [member.id] },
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
    await recordActivity(interaction.channelId!, interaction.client);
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
    { id: "reason", label: "Reason (this deletes the channel)", paragraph: true, max: 800, required: false },
  ]));
}

export async function closeTicket(interaction: ModalSubmitInteraction) {
  const id = interaction.customId.split(":")[2]!;
  const ticket = await getTicket(id);
  const member = await ticketMember(interaction, ticket);
  if (!isStaff(member) && ticket.userId !== member.id) throw new Error("You cannot close this ticket.");
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  automaticCloses.get(interaction.channelId!)?.abort();
  const closed = await ticketJob(interaction.channelId!, () => closeTicketChannel({
    ticket, guild: interaction.guild!, client: interaction.client,
    actor: { id: member.id, name: member.displayName },
    reason: interaction.fields.getTextInputValue("reason").trim() || "Closed",
    announce: message => interaction.editReply(message),
  }));
  if (!closed) await interaction.editReply("This ticket is already closed or being closed.");
}

/** `$close` in a ticket channel: same archive-then-delete path as the Close button. */
export async function closeTicketFromMessage(message: Message) {
  const member = message.member ?? await message.guild!.members.fetch(message.author.id);
  const [ticket] = await db.select().from(shockTickets).where(and(
    eq(shockTickets.channelId, message.channelId), eq(shockTickets.status, "open"),
  ));
  if (!ticket) {
    await message.reply({ content: "Use $close inside an open ticket.", allowedMentions: noMentions });
    return;
  }
  if (!isStaff(member) && ticket.userId !== member.id) {
    await message.reply({ content: "Only the customer or staff can close this ticket.", allowedMentions: noMentions });
    return;
  }
  automaticCloses.get(message.channelId)?.abort();
  try {
    const closed = await ticketJob(message.channelId, () => closeTicketChannel({
      ticket, guild: message.guild!, client: message.client,
      actor: { id: member.id, name: member.displayName },
      reason: "Closed with $close",
      announce: async text => (await textChannel(message.guild!, message.channelId)).send({ content: text, allowedMentions: noMentions }),
    }));
    if (!closed) await message.reply({ content: "This ticket is already closed or being closed.", allowedMentions: noMentions });
  } catch (error) {
    await message.reply({
      content: error instanceof Error ? error.message : "Couldn't close this ticket.", allowedMentions: noMentions,
    }).catch(e => botError("close reply", e));
  }
}

export async function recordActivity(channelId: string, client?: Client, actor?: { userId: string; owner: boolean }) {
  // Synchronously cancel an auto-close, even if its archive is still being uploaded.
  automaticCloses.get(channelId)?.abort();
  pendingHumanActivity.set(channelId, (pendingHumanActivity.get(channelId) ?? 0) + 1);
  const now = new Date();
  try {
    await ticketJob(channelId, async () => {
      const [current] = await db.select().from(shockTickets).where(and(
        eq(shockTickets.channelId, channelId), eq(shockTickets.status, "open"),
      ));
      if (!current) return;
      const [ticket] = await db.update(shockTickets).set({
        ...conversationUpdate(current, actor),
        lastActivityAt: now, reminderSentAt: null, idleStageAt: now,
      }).where(and(eq(shockTickets.channelId, channelId), eq(shockTickets.status, "open"))).returning();
      if (!ticket || !client) return;
      const channel = client.channels.cache.get(channelId);
      if (channel?.type === ChannelType.GuildText) scheduleTicketName(channel, ticketChannelName(ticket));
    });
    unrecordedHumanActivity.delete(channelId);
  } catch (error) {
    // Never auto-delete from a stale timestamp after a human reset failed to save.
    unrecordedHumanActivity.add(channelId);
    throw error;
  } finally {
    const left = (pendingHumanActivity.get(channelId) ?? 1) - 1;
    if (left > 0) pendingHumanActivity.set(channelId, left);
    else pendingHumanActivity.delete(channelId);
  }
}

export async function holdTicket(channelId: string, client: Client) {
  automaticCloses.get(channelId)?.abort();
  return ticketJob(channelId, async () => {
    const [ticket] = await db.update(shockTickets).set({
      idleStage: "hold", idleStageAt: new Date(), reminderSentAt: null,
    }).where(and(eq(shockTickets.channelId, channelId), eq(shockTickets.status, "open"))).returning();
    if (!ticket) throw new Error("Use $hold inside an open ticket.");
    const channel = client.channels.cache.get(channelId);
    if (channel?.type === ChannelType.GuildText) scheduleTicketName(channel, ticketChannelName(ticket));
  });
}

export async function idleReminders(client: Client) {
  const cutoff = new Date(Date.now() - config.idleMs);
  const idle = await db.select().from(shockTickets).where(and(
    eq(shockTickets.status, "open"), lt(shockTickets.lastActivityAt, cutoff),
    inArray(shockTickets.idleStage, ["green", "yellow", "red"])
  ));
  for (const ticket of idle) {
    try {
      if (!ticket.channelId) continue;
      await ticketJob(ticket.channelId, () => advanceIdleTicket(client, ticket.id));
    } catch (error) { botError("ticket inactivity", error); }
  }
}

async function advanceIdleTicket(client: Client, id: string) {
  const ticket = await getTicket(id);
  if (ticket.status !== "open" || !ticket.channelId) return;
  const action = nextIdleAction(ticket);
  const guild = client.guilds.cache.get(ticket.guildId);
  if (!guild || !action) return;
  const channel = await textChannel(guild, ticket.channelId);
  // A message can arrive while Discord/DB fetches are awaiting, before close setup.
  if (pendingHumanActivity.has(channel.id) || unrecordedHumanActivity.has(channel.id)) return;
  const sameState = () => and(
    eq(shockTickets.id, id), eq(shockTickets.status, "open"),
    eq(shockTickets.lastActivityAt, ticket.lastActivityAt),
    eq(shockTickets.idleStage, ticket.idleStage), eq(shockTickets.idleStageAt, ticket.idleStageAt),
  );
  if (action === "close") {
    const controller = new AbortController();
    automaticCloses.set(channel.id, controller);
    try {
      await closeTicketChannel({
        ticket, guild, client, actor: { id: client.user!.id, name: "Shock Market inactivity timer" },
        reason: "Automatically closed after 25 minutes of human inactivity (15-minute yellow warning, 5-minute red warning, 5-minute close countdown).",
        automatic: { signal: controller.signal },
      });
    } catch (error) {
      const [blocked] = await db.update(shockTickets).set({ idleStage: "blocked", idleStageAt: new Date() })
        .where(sameState()).returning();
      if (blocked) await channel.send({
        content: `<@&${config.ownerRoleId}> Automatic closure was paused because I couldn't safely archive this ticket. ` +
          "Please check /ticketsettings and bot permissions. This ticket has been kept.",
        allowedMentions: { parse: [], roles: [config.ownerRoleId], users: [] },
      }).catch(e => botError("auto-close blocked notice", e));
      botError("automatic ticket close", error);
    } finally { automaticCloses.delete(channel.id); }
    return;
  }
  const now = new Date();
  const [won] = await db.update(shockTickets).set({
    idleStage: action, idleStageAt: now,
    ...(action === "yellow" ? { reminderSentAt: now } : {}),
  }).where(sameState()).returning();
  if (!won) return;
  if (pendingHumanActivity.has(channel.id)) return;
  try {
    const warning = await channel.send({
      content: action === "yellow"
        ? `This ticket has been inactive! <@&${config.ownerRoleId}> <@${ticket.userId}>\n` +
          "Please reply when you're ready. It will turn red in 5 minutes and close 5 minutes after that if nobody responds."
        : "This ticket is still inactive! It will close in 5 minutes unless someone sends a message or starts typing.",
      allowedMentions: action === "yellow"
        ? { parse: [], roles: [config.ownerRoleId], users: [ticket.userId] } : noMentions,
    });
    await db.update(shockTickets).set({ idleStageAt: new Date(warning.createdTimestamp) })
      .where(and(eq(shockTickets.id, id), eq(shockTickets.idleStage, action), eq(shockTickets.idleStageAt, now)));
    scheduleTicketName(channel, ticketChannelName(ticket, action));
  } catch (error) {
    // No countdown starts unless its warning was delivered.
    await db.update(shockTickets).set({
      idleStage: ticket.idleStage, idleStageAt: ticket.idleStageAt, reminderSentAt: ticket.reminderSentAt,
    }).where(and(eq(shockTickets.id, id), eq(shockTickets.idleStage, action), eq(shockTickets.idleStageAt, now)));
    throw error;
  }
}

/** Gives the configured access users view and write rights in tickets that were opened before they were added. */
export async function grantTicketAccess(guild: Guild) {
  const open = await db.select().from(shockTickets).where(and(eq(shockTickets.guildId, guild.id), eq(shockTickets.status, "open")));
  const access = { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true, EmbedLinks: true };
  for (const ticket of open) {
    if (!ticket.channelId) continue;
    try {
      const channel = await textChannel(guild, ticket.channelId);
      for (const userId of config.ticketAccessUserIds) {
        if (userId === ticket.userId || channel.permissionOverwrites.cache.get(userId)?.allow.has(PermissionFlagsBits.ViewChannel)) continue;
        await channel.permissionOverwrites.edit(userId, access);
      }
    } catch (error) { botError("grant ticket access", error); }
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
      const now = new Date();
      await db.update(shockTickets).set({
        channelId, status: "open", lastActivityAt: now, ...conversationUpdate(ticket), idleStageAt: now, reminderSentAt: null,
        closedAt: null, closedBy: null, closedName: null, closeReason: null,
      }).where(eq(shockTickets.id, ticket.id));
      scheduleTicketName(channel, ticketChannelName({ ...ticket, ...conversationUpdate(ticket) }));
      await channel.send({ content: "The bot restarted while handling this ticket. Your ticket is open and your messages have been kept.", components: [ticketButtons(ticket.id, ticket.claimedName)], allowedMentions: noMentions });
    } else {
      await db.update(shockTickets).set({ status: "failed" }).where(eq(shockTickets.id, ticket.id));
    }
  }
}
