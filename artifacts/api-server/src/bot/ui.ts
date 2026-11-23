import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, ModalBuilder,
  StringSelectMenuBuilder, StringSelectMenuOptionBuilder, TextInputBuilder,
  TextInputStyle, escapeMarkdown, type Guild, type GuildMember,
} from "discord.js";
import { categories, config, type Category } from "./config";
import type { ShockTicket } from "@workspace/db";

export const noMentions = { parse: [] as ("users" | "roles" | "everyone")[], repliedUser: false };
export const display = (name: string) => escapeMarkdown(name).slice(0, 180);
export const detailText = (value: string) => escapeMarkdown(value).slice(0, 1000);
export const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th"}`;
export const isOwner = (member: GuildMember) => member.id === member.guild.ownerId || config.ownerUserIds.includes(member.id) || member.roles.cache.has(config.ownerRoleId);
export const isStaff = (member: GuildMember) => isOwner(member) || member.roles.cache.has(config.staffRoleId);
export const embed = (title: string) => new EmbedBuilder().setColor(config.color).setTitle(title).setFooter({ text: "Powered by Shock Team" });

export function findEmoji(guild: Guild, name: string) {
  return guild.emojis.cache.get(name) ?? guild.emojis.cache.find(e =>
    e.name === name || e.name?.toLowerCase() === name.replace(/~\d+$/, "").toLowerCase());
}
export const emojiText = (guild: Guild, name: string) => findEmoji(guild, name)?.toString() ?? "";

type Option = { label: string; value: string; emoji?: string; description?: string };
export function select(guild: Guild, id: string, placeholder: string, options: Option[], multi = false) {
  const menu = new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(placeholder).setMinValues(1)
    .setMaxValues(multi ? options.length : 1);
  menu.addOptions(options.map(o => {
    const item = new StringSelectMenuOptionBuilder().setLabel(o.label).setValue(o.value);
    if (o.description) item.setDescription(o.description);
    const emoji = o.emoji ? findEmoji(guild, o.emoji) : undefined;
    if (emoji) item.setEmoji({ id: emoji.id, name: emoji.name!, animated: emoji.animated ?? false });
    return item;
  }));
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu);
}

export function ticketPanel(guild: Guild) {
  return {
    embeds: [embed("Shock Market | Community Hub").setDescription(
      "Pick the category that matches your request below and our team will take it from there.\n\n" +
      "**__Why Shock Market?__**\n\n" +
      "• Fast — We reply quickly, no long waits.\n" +
      "• Trusted — Every solution is checked before delivery.\n" +
      "• Support — We're with you from start to finish."
    )],
    components: [ticketCategorySelect(guild)],
    allowedMentions: noMentions,
  };
}

export function ticketCategorySelect(guild: Guild, customId = "sm:category") {
  return select(guild, customId, "Choose your ticket category…", [
    ...Object.entries(categories).map(([value, c]) => ({ label: c.label, value, emoji: c.emoji })),
    { label: "Reset selection", value: "reset", emoji: "reset~1" },
  ]);
}

export function modal(id: string, title: string, fields: { id: string; label: string; paragraph?: boolean; max?: number; value?: string; required?: boolean }[]) {
  return new ModalBuilder().setCustomId(id).setTitle(title).addComponents(
    fields.map(f => {
      const input = new TextInputBuilder().setCustomId(f.id).setLabel(f.label)
        .setStyle(f.paragraph ? TextInputStyle.Paragraph : TextInputStyle.Short)
        .setMaxLength(f.max ?? 300).setRequired(f.required ?? true);
      if (f.value !== undefined) input.setValue(f.value);
      return new ActionRowBuilder<TextInputBuilder>().addComponents(input);
    })
  );
}

export const buttonRow = (id: string, label: string, style = ButtonStyle.Primary) =>
  new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style));

export function ticketButtons(id: string, claimed?: string | null) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`sm:claim:${id}`).setLabel(claimed ? `Claimed by ${claimed}`.slice(0, 80) : "Claim")
      .setStyle(ButtonStyle.Success).setDisabled(!!claimed),
    new ButtonBuilder().setCustomId(`sm:close:${id}`).setLabel("Close ticket").setStyle(ButtonStyle.Danger),
  );
}

export function ticketEmbed(guild: Guild, ticket: ShockTicket) {
  const category = categories[ticket.category as Category];
  const labels: Record<string, string> = { Method: "card", Quantity: "box_stock", Product: "box_stock", Amount: "1503109495122034728" };
  const fields = Object.entries(ticket.details).map(([key, value]) => ({
    name: `${labels[key] ? emojiText(guild, labels[key]) : ""} ${key}`.trim(),
    value: `> ${detailText(value)}`,
  }));
  return embed(`${category?.label ?? ticket.category} | ${display(ticket.username)}`)
    .setDescription("Welcome to your Shock Market ticket. Our team will be with you shortly.")
    .addFields(fields)
    .setTimestamp(ticket.createdAt);
}

export function closedEmbed(ticket: ShockTicket) {
  return embed("Ticket Closed")
    .setDescription("Thank you for contacting **Shock Market**.\nYour ticket has been closed.")
    .addFields(
      { name: "Client", value: `${display(ticket.username)}\n\`${ticket.userId}\`` },
      { name: "Category", value: categories[ticket.category as Category]?.label ?? ticket.category },
      ...Object.entries(ticket.details).map(([key, value]) => ({ name: key, value: detailText(value) || "—" })),
      { name: "Closed by", value: display(ticket.closedName ?? "Staff") },
      { name: "Status", value: "Closed" },
      { name: "Ticket ID", value: ticket.channelId ?? ticket.id },
      { name: "Reason", value: detailText(ticket.closeReason ?? "Closed") },
    ).setTimestamp(ticket.closedAt ?? new Date());
}
