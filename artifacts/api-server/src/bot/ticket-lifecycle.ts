import { categories, config, type Category } from "./config";

export type IdleStage = "green" | "yellow" | "red" | "blocked";
type IdleRecord = { idleStage: string; idleStageAt: Date; lastActivityAt: Date };

export function nextIdleAction(ticket: IdleRecord, now = Date.now()) {
  if (ticket.idleStage === "green" && now - ticket.lastActivityAt.getTime() >= config.idleMs) return "yellow";
  if (ticket.idleStage === "yellow" && now - ticket.idleStageAt.getTime() >= config.redAfterMs) return "red";
  if (ticket.idleStage === "red" && now - ticket.idleStageAt.getTime() >= config.closeAfterRedMs) return "close";
  return null;
}

export function ticketChannelName(ticket: { category: string; username: string }, stage: string = "green") {
  const icon = stage === "green" ? "🟢" : stage === "yellow" ? "🟡" : "🔴";
  const product: Record<Category, string> = {
    nitro: "nitro", deco: "deco", boost: "server-boost", exchange: "exchange",
    problem: "problem", other: "other", giveaway: "giveaway",
  };
  const category = product[ticket.category as Category] ??
    categories[ticket.category as Category]?.label ?? "ticket";
  const username = ticket.username.normalize("NFKC").toLowerCase()
    .replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "customer";
  return `${icon}-${category}-${username}`.slice(0, 100);
}

export const autoCloseDm = "Sorry! my owners arent online right now, please make a ticket again later and well see if their online, im closing your ticket now!";
