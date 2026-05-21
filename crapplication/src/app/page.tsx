"use client";

import { useEffect, useMemo, useState } from "react";

type TicketType = "billing" | "technical";

type TicketView = {
  id: string;
  createdAt: number;
  ticketType: TicketType;
  initialPriority: number;
  currentPriority: number;
  displacementCount: number;
  currentStatus: string;
  queuePosition: number;
  locked: boolean;
};

const API_BASE = process.env.NEXT_PUBLIC_TICKET_API_URL ?? "http://localhost:4000";

export default function Home() {
  const [ticketType, setTicketType] = useState<TicketType>("billing");
  const [tickets, setTickets] = useState<TicketView[]>([]);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [syncMessage, setSyncMessage] = useState("Waiting for the first refresh.");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const selectedTicket = useMemo(
    () => tickets.find((ticket) => ticket.id === selectedTicketId) ?? tickets[0] ?? null,
    [selectedTicketId, tickets],
  );

  async function loadTickets() {
    try {
      const response = await fetch(`${API_BASE}/tickets`, { cache: "no-store" });

      if (!response.ok) {
        throw new Error(`Queue service returned ${response.status}`);
      }

      const payload = (await response.json()) as { tickets: TicketView[] };
      setTickets(payload.tickets);
      setErrorMessage(null);
      setSyncMessage(`Updated ${new Date().toLocaleTimeString()}`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Unable to reach queue service");
      setSyncMessage("Using the last successful queue snapshot.");
    }
  }

  useEffect(() => {
    const initialLoad = window.setTimeout(() => {
      void loadTickets();
    }, 0);
    const interval = window.setInterval(() => {
      void loadTickets();
    }, 5000);

    return () => {
      window.clearTimeout(initialLoad);
      window.clearInterval(interval);
    };
  }, []);

  async function submitTicket() {
    setLoading(true);

    try {
      const response = await fetch(`${API_BASE}/tickets`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ticketType }),
      });

      if (!response.ok) {
        throw new Error(`Queue service returned ${response.status}`);
      }

      const payload = (await response.json()) as { ticket: TicketView; tickets: TicketView[] };
      setTickets(payload.tickets);
      setSelectedTicketId(payload.ticket.id);
      setErrorMessage(null);
      setSyncMessage(`Created ${payload.ticket.id} and synced the queue.`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Unable to create ticket");
    } finally {
      setLoading(false);
    }
  }

  const queueIsEmpty = tickets.length === 0;

  return (
    <main className="min-h-screen px-4 py-6 text-slate-50 sm:px-6 lg:px-8">
      <div className="mx-auto flex min-h-[calc(100vh-3rem)] w-full max-w-7xl flex-col gap-6 rounded-4xl border border-white/10 bg-slate-950/70 p-4 shadow-2xl shadow-slate-950/60 backdrop-blur md:p-6">
        <section className="relative overflow-hidden rounded-[28px] border border-white/10 bg-linear-to-br from-sky-500/15 via-cyan-400/10 to-transparent p-6 md:p-8">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(56,189,248,0.22),transparent_30%),radial-gradient(circle_at_bottom_left,rgba(16,185,129,0.18),transparent_28%)]" />
          <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-3xl space-y-4">
              <span className="inline-flex rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-semibold uppercase tracking-[0.3em] text-cyan-200">
                Ticket Queue System
              </span>
              <h1 className="text-4xl font-semibold tracking-tight text-white sm:text-5xl">
                Live support queue with automatic priority aging and displacement limits.
              </h1>
              <p className="max-w-2xl text-base leading-7 text-slate-300 sm:text-lg">
                Customers can create billing or technical tickets from the mobile panel while admins
                watch the queue reorder itself in real time as priorities rise.
              </p>
            </div>

            <div className="grid gap-3 rounded-2xl border border-white/10 bg-slate-900/75 p-4 text-sm text-slate-300 sm:grid-cols-3 lg:min-w-90">
              <div>
                <div className="text-xs uppercase tracking-[0.2em] text-slate-400">Queue size</div>
                <div className="mt-1 text-2xl font-semibold text-white">{tickets.length}</div>
              </div>
              <div>
                <div className="text-xs uppercase tracking-[0.2em] text-slate-400">Sync</div>
                <div className="mt-1 text-sm font-medium text-cyan-200">{syncMessage}</div>
              </div>
              <div>
                <div className="text-xs uppercase tracking-[0.2em] text-slate-400">Service</div>
                <div className="mt-1 text-sm font-medium text-emerald-200">{API_BASE}</div>
              </div>
            </div>
          </div>
          {errorMessage ? (
            <div className="relative mt-4 rounded-2xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
              {errorMessage}
            </div>
          ) : null}
        </section>

        <section className="grid gap-6 xl:grid-cols-[0.9fr_1.1fr]">
          <article className="rounded-3xl border border-white/10 bg-white/5 p-5 shadow-lg shadow-slate-950/30">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-2xl font-semibold text-white">Customer Mobile App</h2>
                <p className="mt-1 text-sm text-slate-400">Create a ticket and inspect your place in line.</p>
              </div>
              <button
                type="button"
                onClick={() => void loadTickets()}
                className="rounded-full border border-white/15 bg-white/5 px-4 py-2 text-sm font-medium text-slate-100 transition hover:bg-white/10"
              >
                Refresh
              </button>
            </div>

            <div className="mt-5 space-y-4 rounded-2xl border border-white/10 bg-slate-950/70 p-4">
              <label className="block text-sm font-medium text-slate-200" htmlFor="ticket-type">
                Ticket type
              </label>
              <select
                id="ticket-type"
                value={ticketType}
                onChange={(event) => setTicketType(event.target.value as TicketType)}
                className="mt-2 w-full rounded-2xl border border-white/10 bg-slate-900 px-4 py-3 text-slate-100 outline-none ring-0 transition focus:border-cyan-300/60"
              >
                <option value="billing">Billing</option>
                <option value="technical">Technical</option>
              </select>

              <button
                type="button"
                onClick={() => void submitTicket()}
                disabled={loading}
                className="inline-flex w-full items-center justify-center rounded-2xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950 transition hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-70"
              >
                {loading ? "Submitting ticket..." : "Submit new ticket"}
              </button>
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <StatCard label="Current ticket" value={selectedTicket?.id ?? "No ticket yet"} />
              <StatCard label="Queue position" value={selectedTicket ? `#${selectedTicket.queuePosition}` : "—"} />
              <StatCard
                label="Priority"
                value={selectedTicket ? String(selectedTicket.currentPriority) : "—"}
              />
              <StatCard
                label="Displacements"
                value={selectedTicket ? String(selectedTicket.displacementCount) : "0"}
              />
            </div>

            <div className="mt-5 rounded-2xl border border-white/10 bg-slate-900/70 p-4">
              <h3 className="text-sm font-semibold uppercase tracking-[0.25em] text-slate-400">
                Selected ticket details
              </h3>
              {selectedTicket ? (
                <div className="mt-4 grid gap-3 text-sm text-slate-300 sm:grid-cols-2">
                  <InfoRow label="Ticket ID" value={selectedTicket.id} />
                  <InfoRow label="Type" value={selectedTicket.ticketType} />
                  <InfoRow label="Current priority" value={String(selectedTicket.currentPriority)} />
                  <InfoRow label="Queue position" value={`#${selectedTicket.queuePosition}`} />
                  <InfoRow label="Status" value={selectedTicket.currentStatus} />
                  <InfoRow label="Locked" value={selectedTicket.locked ? "Yes" : "No"} />
                </div>
              ) : (
                <p className="mt-3 text-sm text-slate-400">Submit a ticket to see its live queue details here.</p>
              )}
            </div>
          </article>

          <article className="rounded-3xl border border-white/10 bg-white/5 p-5 shadow-lg shadow-slate-950/30">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="text-2xl font-semibold text-white">Admin Web App</h2>
                <p className="mt-1 text-sm text-slate-400">
                  Current queue, priorities, and stable ordering with tie-break rules.
                </p>
              </div>
              <div className="text-right text-sm text-slate-400">
                <div>Auto priority aging every 30 seconds</div>
                <div>Max backward displacement: 3</div>
              </div>
            </div>

            <div className="mt-5 overflow-hidden rounded-2xl border border-white/10 bg-slate-950/80">
              <div className="grid grid-cols-[80px_92px_90px_92px_92px_96px_1fr] gap-3 border-b border-white/10 bg-white/5 px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-400">
                <span>Order</span>
                <span>Ticket</span>
                <span>Type</span>
                <span>Priority</span>
                <span>Displaced</span>
                <span>Status</span>
                <span>Created</span>
              </div>

              <div className="max-h-128 divide-y divide-white/5 overflow-auto">
                {queueIsEmpty ? (
                  <div className="px-4 py-10 text-sm text-slate-400">
                    No tickets have been created yet.
                  </div>
                ) : (
                  tickets.map((ticket) => (
                    <button
                      key={ticket.id}
                      type="button"
                      onClick={() => setSelectedTicketId(ticket.id)}
                      className={`grid w-full grid-cols-[80px_92px_90px_92px_92px_96px_1fr] gap-3 px-4 py-4 text-left text-sm transition hover:bg-white/5 ${
                        ticket.id === selectedTicket?.id ? "bg-cyan-400/10" : ""
                      }`}
                    >
                      <span className="font-semibold text-white">#{ticket.queuePosition}</span>
                      <span className="font-mono text-slate-200">{ticket.id}</span>
                      <span className="capitalize text-slate-300">{ticket.ticketType}</span>
                      <span className="text-emerald-200">{ticket.currentPriority}</span>
                      <span className="text-slate-300">{ticket.displacementCount}</span>
                      <span className="text-slate-300">{ticket.currentStatus}</span>
                      <span className="text-slate-400">{new Date(ticket.createdAt).toLocaleTimeString()}</span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </article>
        </section>
      </div>
    </main>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-slate-900/75 p-4">
      <div className="text-xs uppercase tracking-[0.22em] text-slate-400">{label}</div>
      <div className="mt-2 text-xl font-semibold text-white">{value}</div>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/5 px-3 py-2">
      <div className="text-xs uppercase tracking-[0.18em] text-slate-500">{label}</div>
      <div className="mt-1 font-medium text-slate-100">{value}</div>
    </div>
  );
}
