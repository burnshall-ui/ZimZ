"use client";

import { useEffect, useState } from "react";
import type { Approval, ApprovalDecision } from "@/src/lib/approvalEvents";

interface ApprovalCardProps {
  agentName: string;
  approval: Approval;
  /** Further requests of this agent behind this one. */
  more: number;
  onDecided: (approvalId: string) => void;
}

/** Buttons ignore taps for a moment, so one meant for something else cannot approve. */
const ARM_AFTER_MS = 700;

/** Mount with the approval id as key, every request starts fresh. */
export default function ApprovalCard({ agentName, approval, more, onDecided }: ApprovalCardProps) {
  const [armed, setArmed] = useState(false);
  const [sending, setSending] = useState<ApprovalDecision | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setArmed(true), ARM_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  async function decide(decision: ApprovalDecision) {
    setSending(decision);
    setError(null);
    try {
      const res = await fetch(`/api/approvals/${encodeURIComponent(approval.id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: approval.kind, decision }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) throw new Error(data.error ?? `Request failed (${res.status})`);
      onDecided(approval.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Failed to send the decision");
      setSending(null);
    }
  }

  const locked = !armed || sending !== null;
  return (
    <section
      aria-label="Approval request"
      className="shrink-0 rounded-xl border border-amber-400/50 bg-amber-400/10 p-3"
    >
      <p className="text-sm font-medium text-amber-100">
        {approval.kind === "exec" ? `${agentName} wants to run this command:` : `${agentName} asks for your OK:`}
      </p>
      {/* Never cut off or scrollable: the buttons come after the whole command,
          so nothing at its end can be missed. */}
      <pre className="mt-2 whitespace-pre-wrap break-all rounded-lg bg-slate-950 p-2.5 font-mono text-xs leading-relaxed text-slate-100">
        {approval.action || "(no details given)"}
      </pre>
      {approval.cwd && (
        <p className="mt-1.5 break-all text-xs text-slate-400 short:hidden">in {approval.cwd}</p>
      )}
      {approval.warnings.map((warning) => (
        <p key={warning} className="mt-1.5 text-xs text-amber-200">
          {warning}
        </p>
      ))}
      <div className="mt-3 grid grid-cols-2 gap-3 short:mt-2">
        <button
          type="button"
          disabled={locked}
          onClick={() => void decide("deny")}
          className="h-11 rounded-lg border border-slate-500/70 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-700/60 focus-visible:outline-2 focus-visible:outline-cyan-300 disabled:opacity-50"
        >
          {sending === "deny" ? "Denying…" : "Deny"}
        </button>
        <button
          type="button"
          disabled={locked}
          onClick={() => void decide("allow-once")}
          className="h-11 rounded-lg bg-amber-400 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300 disabled:opacity-50"
        >
          {sending === "allow-once" ? "Allowing…" : "Allow once"}
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-xs text-rose-300">
          That did not go through: {error}
        </p>
      )}
      {more > 0 && (
        <p className="mt-2 text-xs text-slate-400">
          {more === 1 ? "One more request" : `${more} more requests`} after this
        </p>
      )}
    </section>
  );
}
