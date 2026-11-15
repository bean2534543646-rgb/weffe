import type { TextChannel } from "discord.js";
import { botError } from "./store";

const work = new Map<string, Promise<unknown>>();
/** Serialize lifecycle state changes per channel, including human resets. */
export async function ticketJob<T>(channelId: string, callback: () => Promise<T>): Promise<T> {
  const previous = work.get(channelId) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(callback);
  work.set(channelId, next);
  try { return await next; }
  finally { if (work.get(channelId) === next) work.delete(channelId); }
}

const names = new Map<string, { channel: TextChannel; pending?: string }>();
/** Discord rate-limits renames. Never let a queued rename block human activity. */
export function scheduleTicketName(channel: TextChannel, name: string) {
  const existing = names.get(channel.id);
  if (existing) { existing.pending = name; return; }
  if (channel.name === name) return;
  const entry = { channel, pending: name as string | undefined };
  names.set(channel.id, entry);
  void (async () => {
    try {
      while (entry.pending) {
        const desired = entry.pending;
        entry.pending = undefined;
        if (channel.name !== desired) {
          try { await channel.setName(desired, "Shock Market ticket activity status"); }
          catch (error) {
            botError("ticket name update", error);
            // A deleted channel must not leave a rename worker running.
            if ((error as { code?: number }).code === 10003) return;
          }
        }
      }
    } finally { names.delete(channel.id); }
  })();
}
