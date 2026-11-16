import { createHash } from "node:crypto";
import { db, shockWelcomes } from "@workspace/db";
import { eq, sql } from "drizzle-orm";

export function welcomeAlreadySent(messageId: string | undefined, joinedAt: number) {
  if (!messageId || !/^\d+$/.test(messageId)) return false;
  const sentAt = Number((BigInt(messageId) >> 22n) + 1420070400000n);
  return sentAt >= joinedAt;
}

export function welcomeNonce(key: string, joinedAt: number) {
  return createHash("sha256").update(`${key}:${joinedAt}`).digest("hex").slice(0, 24);
}

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
export async function withWelcomeJoin(
  key: string, joinedAt: number, sendAndSave: (tx: Transaction, nonce: string) => Promise<void>,
) {
  if (!Number.isFinite(joinedAt) || joinedAt <= 0) throw new Error("Could not confirm the member's join time.");
  await db.transaction(async tx => {
    // A database lock also coordinates updated copies using the same database.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`welcome:${key}`}, 0))`);
    const [existing] = await tx.select({ messageId: shockWelcomes.messageId })
      .from(shockWelcomes).where(eq(shockWelcomes.key, key));
    if (welcomeAlreadySent(existing?.messageId, joinedAt)) return;
    await sendAndSave(tx, welcomeNonce(key, joinedAt));
  });
}
