import type { Guild, GuildMember } from "discord.js";
import { botError } from "./store";

export const hiddenName = "Unknown User";

const lookalikes: Record<string, string> = { "0": "o", "1": "i", "!": "i", "3": "e", "4": "a", "@": "a", "$": "s", "5": "s", "7": "t" };

/** True when the shown name has "shop" or "bio" as a word, including look-alikes like "sh0p in bi0". */
export function isBlockedName(name: string | null | undefined) {
  if (!name) return false;
  const plain = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[01!34@$57]/g, c => lookalikes[c]!);
  const words = plain.split(/[^a-z]+/).filter(Boolean);
  return words.some(w => w === "shop" || w === "bio") || plain.replace(/[^a-z]/g, "").includes("shopinbio");
}

/** Renames members whose shown name is blocked to "Unknown User". Returns true if renamed. */
export async function enforceName(member: GuildMember, isExempt: (m: GuildMember) => boolean) {
  if (member.user.bot || isExempt(member) || !isBlockedName(member.displayName)) return false;
  try {
    await member.setNickname(hiddenName, "Name contained shop/bio");
    return true;
  } catch (error) {
    botError("name guard", error);
    return false;
  }
}

export async function sweepNames(guild: Guild, isExempt: (m: GuildMember) => boolean) {
  const members = await guild.members.fetch();
  let renamed = 0;
  for (const member of members.values()) if (await enforceName(member, isExempt)) renamed++;
  return renamed;
}
