import { AttachmentBuilder, EmbedBuilder, type GuildMember, type PartialGuildMember } from "discord.js";
import { db, shockCounters, shockWelcomes } from "@workspace/db";
import { and, eq, isNull, sql } from "drizzle-orm";
import { config } from "./config";
import { display, emojiText, noMentions, ordinal } from "./ui";
import { welcomeImage } from "./images";
import { textChannel } from "./tickets";
import { botError } from "./store";
import { withWelcomeJoin } from "./welcome-guard";

export async function memberJoined(member: GuildMember) {
  const joinedAt = member.joinedTimestamp ?? (await member.fetch(true)).joinedTimestamp;
  if (!joinedAt) throw new Error("Could not confirm the member's join time.");
  await withWelcomeJoin(`${member.guild.id}:${member.id}`, joinedAt, async (tx, nonce) => {
    const [counter] = await tx.insert(shockCounters).values({ guildId: member.guild.id, joins: member.guild.memberCount })
      .onConflictDoUpdate({ target: shockCounters.guildId, set: { joins: sql`${shockCounters.joins} + 1` } }).returning();
    const position = ordinal(counter!.joins);
    const channel = await textChannel(member.guild, config.welcomeChannelId);
    const content = `Welcome to Shock Market! <@${member.id}>\nYou are the **${position} member**!`;
    const lightweight = process.env.BOT_LOW_MEMORY === "true";
    const image = lightweight ? null : await welcomeImage(member.user.username, member.user.displayAvatarURL({ extension: "png", size: 256 }), position);
    const message = await channel.send({
      content,
      nonce, enforceNonce: true,
      ...(image ? { files: [new AttachmentBuilder(image, { name: "welcome.png" })] } : {
        embeds: [new EmbedBuilder().setColor(config.color).setTitle("Welcome to Shock Market!")
          .setDescription(`${display(member.user.username)}\nYou are the **${position} member**!`)
          .setThumbnail(member.user.displayAvatarURL({ extension: "png", size: 128 }))],
      }),
      allowedMentions: { parse: [], users: [member.id], roles: [] },
    });
    await tx.insert(shockWelcomes).values({
      key: `${member.guild.id}:${member.id}`, guildId: member.guild.id, userId: member.id,
      username: member.user.username, channelId: channel.id, messageId: message.id,
    }).onConflictDoUpdate({
      target: shockWelcomes.key,
      set: { username: member.user.username, channelId: channel.id, messageId: message.id, leftAt: null },
    });
  });
}

export async function memberLeft(member: GuildMember | PartialGuildMember) {
  const [record] = await db.select().from(shockWelcomes).where(and(
    eq(shockWelcomes.key, `${member.guild.id}:${member.id}`), isNull(shockWelcomes.leftAt)
  ));
  // A member who joined before the bot was installed has no original message to reply to.
  if (!record) return;
  const channel = await textChannel(member.guild, record.channelId);
  const content = `**${display(record.username)}** — This user left ${emojiText(member.guild, "SAD") || ":SAD:"} we'll catch you later.. Maybe?`;
  try {
    const original = await channel.messages.fetch(record.messageId);
    await original.reply({ content, allowedMentions: noMentions });
  } catch (error) {
    if ((error as { code?: number }).code !== 10008) throw error;
    botError("original welcome was deleted", error);
    await channel.send({ content, allowedMentions: noMentions });
  }
  await db.update(shockWelcomes).set({ leftAt: new Date() }).where(eq(shockWelcomes.key, record.key));
}
