import { useGetBotStatus, getGetBotStatusQueryKey } from "@workspace/api-client-react";
import { RefreshCw, ArrowUpRight, Zap } from "lucide-react";

export default function StatusPage() {
  const q = useGetBotStatus({ query: { queryKey: getGetBotStatusQueryKey(), refetchInterval: 30000 } });
  const online = q.data?.state === "online";
  const tone = q.isLoading ? "checking" : q.isError ? "unreachable" : online ? "online" : (q.data?.state || "offline");
  const color = q.isLoading ? "hsl(216 22% 62%)" : q.isError ? "hsl(var(--destructive))" : online ? "hsl(var(--primary))" : "hsl(28 90% 60%)";
  const message = q.isLoading ? "Contacting the bot..." : q.isError ? "Could not reach the status service. Try refreshing." : q.data?.message;
  const updated = q.dataUpdatedAt ? new Date(q.dataUpdatedAt).toLocaleTimeString() : null;

  return (
    <main className="min-h-[100dvh] flex items-center justify-center px-5 py-12">
      <div className="w-full max-w-md">
        <div className="rise flex items-center gap-3 mb-10">
          <div className="h-10 w-10 grid place-items-center rounded-md bg-primary text-primary-foreground -rotate-6">
            <Zap className="h-5 w-5" strokeWidth={2.5} />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight leading-none" data-testid="text-brand">Shock Market</h1>
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground mt-1">Shop bot status</p>
          </div>
        </div>

        <section className="rise rounded-xl border border-card-border bg-card/80 backdrop-blur p-6" style={{ animationDelay: "80ms" }}>
          <div className="flex items-center gap-3">
            <span className="relative flex h-3 w-3">
              {online && <span className="ping2 absolute inset-0 rounded-full" style={{ background: color }} />}
              <span className="relative h-3 w-3 rounded-full transition-colors duration-500" style={{ background: color }} />
            </span>
            <span className="font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">Connection</span>
          </div>
          <p key={tone} className="rise mt-4 text-5xl font-extrabold tracking-tight capitalize" style={{ color }} data-testid="status-state">
            {tone}
          </p>
          <p className="mt-3 text-sm text-foreground/80 min-h-[1.25rem]" data-testid="text-status-message">
            {q.isLoading ? <span className="inline-block h-4 w-48 rounded bg-muted animate-pulse align-middle" /> : message}
          </p>
          <div className="mt-6 pt-4 border-t border-border flex items-center justify-between gap-3">
            <span className="font-mono text-[11px] text-muted-foreground" data-testid="text-updated">
              {updated ? `Checked ${updated}` : "Not checked yet"}
            </span>
            <button
              onClick={() => q.refetch()}
              disabled={q.isFetching}
              data-testid="button-refresh"
              className="inline-flex items-center gap-2 rounded-md border border-input px-3 py-1.5 text-sm font-medium transition-[transform,opacity] hover:bg-secondary active:scale-95 disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${q.isFetching ? "animate-spin" : ""}`} />
              {q.isFetching ? "Checking" : "Refresh"}
            </button>
          </div>
        </section>

        <a
          href="https://discord.com/channels/1546266739057234002"
          target="_blank"
          rel="noreferrer"
          data-testid="link-discord"
          className="rise group mt-4 flex items-center justify-between rounded-xl bg-primary text-primary-foreground px-6 py-4 font-bold transition-transform hover:-translate-y-0.5"
          style={{ animationDelay: "160ms" }}
        >
          Open the Discord server
          <ArrowUpRight className="h-5 w-5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
        </a>
        <p className="mt-6 text-center font-mono text-[11px] text-muted-foreground">Updates every 30 seconds</p>
      </div>
    </main>
  );
}
