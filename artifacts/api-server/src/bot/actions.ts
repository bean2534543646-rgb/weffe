import {
  AttachmentBuilder, ChannelType, MessageFlags, PermissionFlagsBits, type ChatInputCommandInteraction,
  type Message, type ModalSubmitInteraction, type TextChannel,
} from "discord.js";
import { db, shockSettings, shockTickets } from "@workspace/db";
import { and, eq } from "drizzle-orm";
import { config, tos } from "./config";
import { display, embed, emojiText, isOwner, isStaff, modal, noMentions, ticketPanel } from "./ui";
import { uploadedImage } from "./images";
import { closeTicketFromMessage, holdTicket, textChannel } from "./tickets";
import { createTranscript, transcriptFile } from "./transcript";
import { botError } from "./store";

export async function sendTos(guild: NonNullable<Message["guild"]>) {
  const channel = await textChannel(guild, config.tosChannelId);
  // Preserve every paragraph while respecting Discord's 2,000-character message limit.
  let chunk = "";
  for (const paragraph of tos.split("\n\n")) {
    if ((chunk + "\n\n" + paragraph).length > 1950) {
      await channel.send({ content: chunk, allowedMentions: noMentions });
      chunk = "";
    }
    chunk += (chunk ? "\n\n" : "") + paragraph;
  }
  if (chunk) await channel.send({ content: chunk, allowedMentions: noMentions });
}

async function owner(i: ChatInputCommandInteraction | ModalSubmitInteraction) {
  const member = await i.guild!.members.fetch(i.user.id);
  if (!isOwner(member)) throw new Error("This command is only available to the Shock Market owners.");
  return member;
}

export async function sayModal(i: ModalSubmitInteraction) {
  await owner(i);
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const channel = await textChannel(i.guild!, i.channelId!);
  await channel.send({ content: i.fields.getTextInputValue("text"), allowedMentions: noMentions });
  await i.editReply("Message sent.");
}

export async function slashCommand(i: ChatInputCommandInteraction) {
  if (!i.guild || i.guildId !== config.guildId) throw new Error("This bot is configured for Shock Market.");
  if (i.commandName === "transcript") {
    const [ticket] = await db.select().from(shockTickets).where(and(eq(shockTickets.guildId, i.guildId), eq(shockTickets.channelId, i.channelId)));
    if (!ticket) throw new Error("Use /transcript inside a ticket.");
    const member = await i.guild.members.fetch(i.user.id);
    if (!isStaff(member) && member.id !== ticket.userId) throw new Error("You cannot download this ticket.");
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const channel = await textChannel(i.guild, i.channelId);
    // Transcripts saved by older versions are HTML; rebuild those from the channel.
    const saved = ticket.status === "closed" && !ticket.transcript?.startsWith("<!doctype") ? ticket.transcript : null;
    const transcript = saved ?? await createTranscript(channel);
    return i.editReply({ content: saved ? "Saved ticket transcript." : "Current ticket transcript.", files: [transcriptFile(transcript, ticket)] });
  }
  const member = await owner(i);
  if (i.commandName === "say") {
    // Discord's inline slash input can flatten pasted newlines. Always let the
    // owner paste/review the raw Markdown in a paragraph field before sending.
    return i.showModal(modal("sm:say", "Paste your formatted message", [{
      id: "text", label: "Paste text here — keep your line breaks",
      paragraph: true, max: 2000, value: i.options.getString("text") || undefined,
    }]));
  }
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  if (i.commandName === "changepfp" || i.commandName === "changerbanner" || i.commandName === "changebanner") {
    const isAvatar = i.commandName === "changepfp";
    const image = await uploadedImage(i.options.getAttachment("image", true), isAvatar ? "avatar" : "banner");
    await i.client.user.edit(isAvatar ? { avatar: image } : { banner: image });
    return i.editReply(`Bot ${isAvatar ? "profile picture" : "banner"} updated. Discord may take a moment to show it.`);
  }
  if (i.commandName === "vouchformat") {
    const sellerId = i.options.getString("user", true);
    if (!(config.vouchUsers as readonly string[]).includes(sellerId)) throw new Error("Choose one of the configured sellers.");
    const clean = (s: string) => s.replace(/`/g, "'").replace(/[\r\n]/g, " ");
    const sentence = `+rep <@${sellerId}> bought ${clean(i.options.getString("product", true))} for ${clean(i.options.getString("price", true))} ${clean(i.options.getString("payment", true))}.`;
    const channel = await textChannel(i.guild, i.channelId);
    await channel.send({
      content: `**- \`\`${sentence}\`\`**\n\nPlease put this in https://discord.com/channels/${config.guildId}/${config.vouchChannelId}\n\n-# copy past **THX${emojiText(i.guild, "c_happyflower")}**`,
      allowedMentions: noMentions,
    });
    return i.editReply("Vouch format sent in this channel.");
  }
  if (i.commandName === "deal-approved") {
    const buyer = i.options.getUser("buyer", true);
    const seller = i.options.getUser("seller") ?? i.user;
    const buyerMember = await i.guild.members.fetch(buyer.id).catch(() => null);
    const sellerMember = await i.guild.members.fetch(seller.id).catch(() => null);
    const image = await uploadedImage(i.options.getAttachment("image", true), "proof");
    const channel = await textChannel(i.guild, config.dealChannelId);
    const proof = new AttachmentBuilder(image, { name: "deal-proof.png" });
    await channel.send({
      embeds: [embed("Deal Approved").setColor(0x59b86a).setDescription("Verified and completed successfully")
        .addFields(
          { name: "Seller", value: display(sellerMember?.displayName ?? seller.username) },
          { name: "Buyer", value: display(buyerMember?.displayName ?? buyer.username) },
          ...(["product", "payment", "payment-info", "amount"] as const).map(key => ({
            name: ({ product: "Product", payment: "Payment", "payment-info": "Payment info", amount: "Amount" })[key],
            value: i.options.getString(key, true),
          })),
        ).setImage("attachment://deal-proof.png").setFooter({ text: "Shock Market • Deal approved" }).setTimestamp()],
      files: [proof], allowedMentions: noMentions,
    });
    return i.editReply(`Deal approved and posted in <#${config.dealChannelId}>.`);
  }
  if (i.commandName === "ticketpanel") {
    const channel = await textChannel(i.guild, i.channelId);
    await channel.send(ticketPanel(i.guild));
    return i.editReply("Ticket panel posted.");
  }
  if (i.commandName === "tospanel") {
    await sendTos(i.guild);
    return i.editReply(`Terms of service posted in <#${config.tosChannelId}>.`);
  }
  if (i.commandName === "ticketsettings") {
    const selected = i.options.getChannel("transcripts", true);
    const channel = await textChannel(i.guild, selected.id);
    const [ticketLog] = await db.select({ id: shockTickets.id }).from(shockTickets).where(eq(shockTickets.channelId, channel.id)).limit(1);
    if (ticketLog) throw new Error("Choose a permanent staff log channel, not a ticket channel that can be deleted.");
    if (channel.permissionsFor(i.guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel)) {
      throw new Error("Choose a private staff-only channel. Transcripts contain private customer conversations.");
    }
    if (!channel.permissionsFor(i.client.user)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks])) {
      throw new Error("The bot needs View Channel, Send Messages, Attach Files, and Embed Links in the transcript channel.");
    }
    await db.insert(shockSettings).values({ guildId: i.guildId, transcriptChannelId: channel.id })
      .onConflictDoUpdate({ target: shockSettings.guildId, set: { transcriptChannelId: channel.id } });
    return i.editReply(`Ticket transcripts will also be sent to <#${channel.id}>.`);
  }
  throw new Error("Unknown command.");
}

export async function prefixCommand(message: Message) {
  if (!message.guild || message.guildId !== config.guildId || message.author.bot) return;
  const cmd = message.content.trim().toLowerCase();
  if (!["$ticketpanel", "$tospanel", "$changepfp", "$changebanner", "$hold", "$close"].includes(cmd)) return;
  const member = await message.guild.members.fetch(message.author.id);
  if (cmd === "$close") {
    await closeTicketFromMessage(message);
    return;
  }
  if (cmd === "$hold") {
    if (!isStaff(member)) {
      await message.reply({ content: "Only the Shock Market team can put a ticket on hold.", allowedMentions: noMentions });
      return;
    }
    await holdTicket(message.channelId, message.client);
    await message.reply({
      content: "This ticket is on hold. Its name will turn white and it won't close automatically. You can still close it manually when finished.",
      allowedMentions: noMentions,
    });
    return;
  }
  if (!isOwner(member)) {
    await message.reply({ content: "This command is only available to the Shock Market owners.", allowedMentions: noMentions });
    return;
  }
  if (cmd === "$changepfp" || cmd === "$changebanner") {
    const attachment = message.attachments.first();
    if (!attachment) {
      await message.reply({
        content: `Attach an image to the same message as \`${cmd}\`. The image must be smaller than ${cmd === "$changebanner" ? 25 : 8} MB.`,
        allowedMentions: noMentions,
      });
      return;
    }
    const isAvatar = cmd === "$changepfp";
    const label = isAvatar ? "profile picture" : "banner";
    const progress = await message.reply({ content: `Updating the bot's ${label}…`, allowedMentions: noMentions });
    try {
      const image = await uploadedImage(attachment, isAvatar ? "avatar" : "banner");
      if (!message.client.user) throw new Error("The bot is not ready.");
      await message.client.user.edit(isAvatar ? { avatar: image } : { banner: image });
      await progress.edit({
        content: `Bot ${label} updated. Discord may take a moment to show it.`,
        allowedMentions: noMentions,
      });
    } catch (error) {
      botError(`prefix ${cmd}`, error);
      await progress.edit({
        content: `Couldn't update the bot's ${label}. Use a PNG, JPG, WebP, GIF, or AVIF image smaller than ${isAvatar ? 8 : 25} MB. If you've changed it recently, Discord may be rate-limiting changes; please try again later.`,
        allowedMentions: noMentions,
      });
    }
    return;
  }
  if (message.channel.type !== ChannelType.GuildText) return;
  if (cmd === "$ticketpanel") await message.channel.send(ticketPanel(message.guild));
  else {
    await sendTos(message.guild);
    if (message.channelId !== config.tosChannelId) await message.reply({
      content: `Terms of service posted in <#${config.tosChannelId}>.`, allowedMentions: noMentions,
    });
  }
}
