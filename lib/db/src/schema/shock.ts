import { pgTable, text, integer, timestamp, jsonb, uniqueIndex, boolean } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";

export const shockCounters = pgTable("shock_counters", {
  guildId: text("guild_id").primaryKey(),
  joins: integer("joins").notNull(),
});

export const shockWelcomes = pgTable("shock_welcomes", {
  key: text("key").primaryKey(),
  guildId: text("guild_id").notNull(),
  userId: text("user_id").notNull(),
  username: text("username").notNull(),
  channelId: text("channel_id").notNull(),
  messageId: text("message_id").notNull(),
  leftAt: timestamp("left_at", { withTimezone: true }),
});

export type OrderDetails = Record<string, string>;
export type WizardData = {
  category: string;
  stage: string;
  types?: string[];
  details: OrderDetails;
};

export const shockDrafts = pgTable("shock_drafts", {
  id: text("id").primaryKey(),
  guildId: text("guild_id").notNull(),
  userId: text("user_id").notNull(),
  data: jsonb("data").$type<WizardData>().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const shockSettings = pgTable("shock_settings", {
  guildId: text("guild_id").primaryKey(),
  transcriptChannelId: text("transcript_channel_id"),
});

export const shockTickets = pgTable("shock_tickets", {
  id: text("id").primaryKey(),
  guildId: text("guild_id").notNull(),
  userId: text("user_id").notNull(),
  username: text("username").notNull(),
  category: text("category").notNull(),
  channelId: text("channel_id").unique(),
  headerMessageId: text("header_message_id"),
  status: text("status").notNull().default("creating"),
  details: jsonb("details").$type<OrderDetails>().notNull(),
  claimedBy: text("claimed_by"),
  claimedName: text("claimed_name"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastActivityAt: timestamp("last_activity_at", { withTimezone: true }).notNull().defaultNow(),
  reminderSentAt: timestamp("reminder_sent_at", { withTimezone: true }),
  idleStage: text("idle_stage").notNull().default("green"),
  idleStageAt: timestamp("idle_stage_at", { withTimezone: true }).notNull().defaultNow(),
  ownerSpoken: boolean("owner_spoken").notNull().default(false),
  clientSpoken: boolean("client_spoken").notNull().default(false),
  conversationChecked: boolean("conversation_checked").notNull().default(false),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  closedBy: text("closed_by"),
  closedName: text("closed_name"),
  closeReason: text("close_reason"),
  transcript: text("transcript"),
}, (table) => [
  uniqueIndex("shock_one_active_ticket").on(table.guildId, table.userId, table.category)
    .where(sql`${table.status} in ('creating', 'open', 'closing')`),
]);

export const insertShockTicketSchema = createInsertSchema(shockTickets);
export const insertShockDraftSchema = createInsertSchema(shockDrafts);
export type ShockTicket = typeof shockTickets.$inferSelect;
