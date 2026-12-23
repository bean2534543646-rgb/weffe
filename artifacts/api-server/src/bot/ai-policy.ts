export const AI_PREFIX = "**Shock AI**";
export const AI_STATE = "AI assistance";

export function shortAiReply(text: string) {
  const clean = redactSupportText(text).replace(/\s+/g, " ").trim();
  const limited = clean.split(" ").slice(0, 50).join(" ").slice(0, 320);
  if (limited === clean) return clean;
  // Prefer a complete sentence. Otherwise cut at a word boundary, never mid-word.
  const end = [...limited.matchAll(/[.!?](?=\s|$)/g)].at(-1)?.index;
  if (end !== undefined && end >= 8) return limited.slice(0, end + 1);
  const space = limited.lastIndexOf(" ");
  return space < 0 ? "Please describe the problem briefly so I can help." : limited.slice(0, space).trimEnd() + "…";
}

const scamWords = /\b(?:scam(?:s|mer|mers|med|ming)?|scammed|fraud(?:ster|sters)?|rip(?:ped)?[ -](?:me[ -])?off)\b/gi;
/** True when text is about a scammer/fraud report. These are collected by the AI first, then handed to an owner. */
export const isScamReport = (text: string) => new RegExp(scamWords.source, "i").test(text);
/** Owner triggers other than the scam words themselves (refunds, "owner please", payment disputes...). */
export const needsOwnerBeyondScam = (text: string) => needsOwner(text.replace(scamWords, " "));

export function needsOwner(text: string) {
  return /\b(owner|human|real person|manager|refund|chargeback|scam(?:med)?|dispute|payment (?:missing|failed|not received)|paid but|never received|account (?:stolen|hacked)|staff please)\b/i.test(text);
}

// Best-effort redaction, not a reason to ask customers to share secrets.
export function redactSupportText(text: string) {
  return text
    .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/gi, "[private key removed]")
    .replace(/\b(?:password|passwd|token|secret|api[_ -]?key|seed phrase|recovery phrase)\s*[:=]\s*[^\n]+/gi, "[secret removed]")
    .replace(/\b(?:sk-[A-Za-z0-9_-]{12,}|[A-Za-z0-9_-]{23,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{20,})\b/g, "[token removed]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email removed]")
    .replace(/https?:\/\/\S+/gi, "[link removed]")
    .replace(/<[@#][!&]?\d+>/g, "[Discord reference]")
    .slice(0, 1600);
}

export function parseAiReply(raw: string): { reply: string; needsOwner: boolean } {
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== "object" || !("reply" in value) || !("needs_owner" in value) ||
      typeof value.reply !== "string" || typeof value.needs_owner !== "boolean" || !value.reply.trim()) {
    throw new Error("Invalid AI response");
  }
  return { reply: shortAiReply(value.reply), needsOwner: value.needs_owner };
}

export function createAiBudget() {
  const tickets = new Map<string, { started: number; calls: number }>();
  let global = { started: 0, calls: 0 };
  return (ticketId: string, now = Date.now()) => {
    const windowMs = 10 * 60_000;
    for (const [id, entry] of tickets) if (now - entry.started >= windowMs) tickets.delete(id);
    if (now - global.started >= windowMs) global = { started: now, calls: 0 };
    const entry = tickets.get(ticketId) ?? { started: now, calls: 0 };
    if (entry.calls >= 10 || global.calls >= 60) return false;
    tickets.set(ticketId, { started: entry.started, calls: entry.calls + 1 });
    global.calls++;
    return true;
  };
}
