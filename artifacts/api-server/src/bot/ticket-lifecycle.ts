import { categories, config, type Category } from "./config";

export type IdleStage = "green" | "yellow" | "red" | "blocked" | "engaged" | "hold";
type Conversation = { idleStage?: string; ownerSpoken?: boolean; clientSpoken?: boolean; conversationChecked?: boolean };
type IdleRecord = Conversation & { idleStage: string; idleStageAt: Date; lastActivityAt: Date };

export function idleProtected(ticket: Conversation) {
  return ticket.idleStage === "hold" || ticket.idleStage === "engaged" ||
    Boolean(ticket.ownerSpoken && ticket.clientSpoken) || ticket.conversationChecked === false;
}

export function conversationUpdate(ticket: Conversation & { userId: string }, actor?: { userId: string; owner: boolean }) {
  const ownerSpoken = Boolean(ticket.ownerSpoken || (actor?.owner && actor.userId !== ticket.userId));
  const clientSpoken = Boolean(ticket.clientSpoken || actor?.userId === ticket.userId);
  return {
    ownerSpoken, clientSpoken,
    idleStage: ticket.idleStage === "hold" ? "hold" :
      ownerSpoken && clientSpoken ? "engaged" : "green",
  };
}

export function nextIdleAction(ticket: IdleRecord, now = Date.now()) {
  if (idleProtected(ticket)) return null;
  if (ticket.idleStage === "green" && now - ticket.lastActivityAt.getTime() >= config.idleMs) return "yellow";
  if (ticket.idleStage === "yellow" && now - ticket.idleStageAt.getTime() >= config.redAfterMs) return "red";
  if (ticket.idleStage === "red" && now - ticket.idleStageAt.getTime() >= config.closeAfterRedMs) return "close";
  return null;
}

export function ticketChannelName(ticket: { category: string; username: string; idleStage?: string }, stage: string = ticket.idleStage ?? "green") {
  const icon = stage === "hold" ? "⚪" : stage === "green" || stage === "engaged" ? "🟢" : stage === "yellow" ? "🟡" : "🔴";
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
