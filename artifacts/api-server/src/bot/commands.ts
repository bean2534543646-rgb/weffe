import { ChannelType, SlashCommandBuilder } from "discord.js";
import { config } from "./config";

export const commands = [
  new SlashCommandBuilder().setName("changepfp").setDescription("Owner: change the bot's profile picture")
    .addAttachmentOption(o => o.setName("image").setDescription("New bot profile picture").setRequired(true)),
  new SlashCommandBuilder().setName("changerbanner").setDescription("Owner: change the bot's banner")
    .addAttachmentOption(o => o.setName("image").setDescription("New bot banner (animated GIFs up to 25 MB)").setRequired(true)),
  new SlashCommandBuilder().setName("changebanner").setDescription("Owner: change the bot's banner")
    .addAttachmentOption(o => o.setName("image").setDescription("New bot banner (animated GIFs up to 25 MB)").setRequired(true)),
  new SlashCommandBuilder().setName("vouchformat").setDescription("Owner: generate a customer's vouch message")
    .addStringOption(o => o.setName("user").setDescription("Seller").setRequired(true).addChoices(
      ...config.vouchUsers.map(id => ({ name: id, value: id }))
    ))
    .addStringOption(o => o.setName("product").setDescription("Product purchased").setMaxLength(200).setRequired(true))
    .addStringOption(o => o.setName("price").setDescription("Price, e.g. 15$").setMaxLength(80).setRequired(true))
    .addStringOption(o => o.setName("payment").setDescription("Payment type, e.g. ltc").setMaxLength(80).setRequired(true)),
  new SlashCommandBuilder().setName("deal-approved").setDescription("Owner: publish a completed deal, without pinging anyone")
    .addUserOption(o => o.setName("buyer").setDescription("Buyer").setRequired(true))
    .addStringOption(o => o.setName("product").setDescription("Product").setMaxLength(500).setRequired(true))
    .addStringOption(o => o.setName("payment").setDescription("Payment method").setMaxLength(200).setRequired(true))
    .addStringOption(o => o.setName("payment-info").setDescription("Payment info / price").setMaxLength(500).setRequired(true))
    .addStringOption(o => o.setName("amount").setDescription("Quantity, e.g. 1x").setMaxLength(100).setRequired(true))
    .addAttachmentOption(o => o.setName("image").setDescription("Image (required)").setRequired(true))
    .addUserOption(o => o.setName("seller").setDescription("Seller; defaults to yourself")),
  new SlashCommandBuilder().setName("say").setDescription("Owner: open a multiline editor preserving message formatting")
    .addStringOption(o => o.setName("text").setDescription("Optional draft; review line breaks in the editor before sending").setMaxLength(2000)),
  new SlashCommandBuilder().setName("ticketsettings").setDescription("Owner: set the private ticket transcript channel")
    .addChannelOption(o => o.setName("transcripts").setDescription("Private staff-only log channel")
      .addChannelTypes(ChannelType.GuildText).setRequired(true)),
  new SlashCommandBuilder().setName("transcript").setDescription("Download this ticket's saved or current transcript"),
  new SlashCommandBuilder().setName("ticketpanel").setDescription("Owner: post the Shock Market ticket menu"),
  new SlashCommandBuilder().setName("tospanel").setDescription("Owner: post the terms of service in the configured channel"),
].map(c => c.setDMPermission(false));
