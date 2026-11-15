import { db, shockDrafts, shockTickets, type WizardData } from "@workspace/db";
import { and, eq, gt } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { logger } from "../lib/logger";

export function botError(context: string, error: unknown) {
  const value = error as { code?: string; message?: string };
  // Do not log Discord request objects: they may include authentication headers.
  logger.error({ context, code: value?.code, message: String(value?.message ?? "Unknown error")
    .replaceAll(process.env.DISCORD_BOT_TOKEN || "__missing_token__", "[redacted]") }, "Discord operation failed");
}

export async function newDraft(guildId: string, userId: string, data: WizardData) {
  const id = randomUUID();
  await db.insert(shockDrafts).values({ id, guildId, userId, data, expiresAt: new Date(Date.now() + 30 * 60_000) });
  return { id, data };
}

export async function getDraft(id: string, guildId: string, userId: string) {
  const [draft] = await db.select().from(shockDrafts).where(and(
    eq(shockDrafts.id, id), eq(shockDrafts.guildId, guildId), eq(shockDrafts.userId, userId), gt(shockDrafts.expiresAt, new Date())
  ));
  if (!draft) throw new Error("This form expired or belongs to someone else. Please choose a category again.");
  return draft;
}

export async function saveDraft(id: string, data: WizardData) {
  await db.update(shockDrafts).set({ data }).where(eq(shockDrafts.id, id));
}
export async function getTicket(id: string) {
  const [ticket] = await db.select().from(shockTickets).where(eq(shockTickets.id, id));
  if (!ticket) throw new Error("Ticket record not found.");
  return ticket;
}
