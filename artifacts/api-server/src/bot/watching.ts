export type WatchableTicket = { id: string; username: string };

export const idleStatus = "Shock Market tickets";
const MIN_WATCH_MS = 4 * 60_000;
const MAX_WATCH_MS = 25 * 60_000;

export function watchText(username: string) {
  return `${username.replace(/[\r\n]+/g, " ").slice(0, 60)}'s ticket`;
}

/**
 * The bot's "Watching" status follows one open ticket at a time. It moves to another random
 * open ticket after a random 4–25 minutes, or sooner if the ticket closes. Each new ticket
 * gets a new start time, which Discord's own elapsed timer counts from.
 */
export function createWatcher(options: {
  openTickets: () => Promise<WatchableTicket[]>;
  setStatus: (text: string, startedAt?: number) => unknown;
  now?: () => number;
  random?: () => number;
}) {
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;
  let current: { id: string; username: string; since: number; until: number } | undefined;
  let lastKey: string | undefined;
  return async function tick() {
    const tickets = await options.openTickets();
    const t = now();
    const stillOpen = current && tickets.some(x => x.id === current!.id);
    if (!stillOpen || t >= current!.until) {
      const others = tickets.filter(x => x.id !== current?.id);
      const pool = others.length ? others : tickets;
      const next = pool[Math.floor(random() * pool.length)];
      current = next ? {
        id: next.id, username: next.username, since: t,
        until: t + MIN_WATCH_MS + Math.floor(random() * (MAX_WATCH_MS - MIN_WATCH_MS)),
      } : undefined;
    }
    const key = current ? `${current.id}:${current.since}` : "idle";
    if (key === lastKey) return;
    lastKey = key;
    await (current ? options.setStatus(watchText(current.username), current.since) : options.setStatus(idleStatus));
  };
}
