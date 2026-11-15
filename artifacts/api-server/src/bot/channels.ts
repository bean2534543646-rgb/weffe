import { ChannelType, type Guild, type TextChannel } from "discord.js";

export async function textChannel(guild: Guild, id: string): Promise<TextChannel> {
  const channel = await guild.channels.fetch(id);
  if (channel?.type !== ChannelType.GuildText) throw new Error(`Configured channel ${id} is missing or isn't a text channel.`);
  return channel;
}
